import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sort } from "remeda";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  generateAiRecommendations,
  listAiRecommendations,
  parseRecommendationsResponse,
  updateAiRecommendationStatus,
} from "./aiVisibilityRecommendations";
import { configuration } from "./aiVisibilityTestFixtures";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const envMocks = vi.hoisted(() => ({
  getOptionalEnvValue: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1" },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/runtime-env", () => envMocks);

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  await testDb.seedProject();
  const values: Record<string, string | undefined> = {
    AI_SENTIMENT_BASE_URL: "https://hetzner-llm.example/v1",
    AI_SENTIMENT_API_KEY: "hz-key",
    AI_SENTIMENT_MODEL: "GLM-5.3",
  };
  envMocks.getOptionalEnvValue.mockImplementation((k: string) =>
    Promise.resolve(values[k]),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseRecommendationsResponse", () => {
  it("parses fenced JSON, strips unsafe URLs, and drops invalid categories", () => {
    const raw = [
      "```json",
      JSON.stringify({
        recommendations: [
          {
            category: "Outreach",
            priority: "High",
            title: "Pitch review site",
            description: "Ask to be added to their comparison guide.",
            targetTopic: "SEO Tools",
            targetUrl: "javascript:alert(1)",
            evidence: ["guide.test cited in 4 answers"],
          },
          {
            category: "invalid",
            priority: "low",
            title: "Skip me",
            description: "Bad category",
          },
        ],
      }),
      "```",
    ].join("\n");

    expect(parseRecommendationsResponse(raw)).toEqual([
      {
        category: "outreach",
        priority: "high",
        title: "Pitch review site",
        description: "Ask to be added to their comparison guide.",
        targetTopic: "SEO Tools",
        targetUrl: null,
        evidence: ["guide.test cited in 4 answers"],
      },
    ]);
  });

  it("coerces string evidence, clamps fields, and skips malformed siblings", () => {
    const longTitle = "T".repeat(250);
    const longDesc = "D".repeat(1600);
    const longTopic = "K".repeat(140);
    const longEvidence = "E".repeat(350);
    const raw = JSON.stringify({
      recommendations: [
        {
          category: "content",
          title: longTitle,
          description: longDesc,
          targetTopic: longTopic,
          targetUrl: "https://example.com/page",
          evidence: longEvidence,
        },
        {
          category: "outreach",
          title: "",
          description: "Missing title should be skipped",
        },
        {
          category: "citation",
          priority: "low",
          title: "Valid sibling",
          description: "Should survive malformed sibling.",
          evidence: ["first", 123, "  ", "second"],
        },
      ],
    });

    expect(parseRecommendationsResponse(raw)).toEqual([
      {
        category: "content",
        priority: "medium",
        title: "T".repeat(200),
        description: "D".repeat(1500),
        targetTopic: "K".repeat(120),
        targetUrl: "https://example.com/page",
        evidence: ["E".repeat(300)],
      },
      {
        category: "citation",
        priority: "low",
        title: "Valid sibling",
        description: "Should survive malformed sibling.",
        targetTopic: null,
        targetUrl: null,
        evidence: ["first", "second"],
      },
    ]);
  });
});

const mockLlm = (title: string) =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              recommendations: [
                {
                  category: "outreach",
                  priority: "high",
                  title,
                  description: "Request inclusion.",
                  targetTopic: "General",
                  targetUrl: "https://guide.test/seo",
                  evidence: ["guide.test cited"],
                },
              ],
            }),
          },
        },
      ],
    }),
    { status: 200 },
  );

describe("generateAiRecommendations", () => {
  it("omits response_format, saves items, and preserves done items on regenerate", async () => {
    const config = configuration({
      engines: ["chatgpt"],
      prompts: [{ text: "Best open source SEO tool?" }],
    });
    await repo.saveConfiguration(config);
    const runId = "00000000-0000-4000-8000-000000000030";
    await repo.createRun(
      {
        id: runId,
        trackerId: config.tracker.id,
        projectId: "project",
        trigger: "manual",
        status: "completed",
        locationCode: 2840,
        languageCode: "en",
        createdAt: "2026-10-01T12:00:00.000Z",
        completedAt: "2026-10-01T12:01:00.000Z",
      },
      [
        {
          id: "obs-rec",
          runId,
          promptId: config.prompts[0].id,
          engine: "chatgpt",
          branded: false,
        },
      ],
    );
    await repo.persistAnswer({
      observationId: "obs-rec",
      values: { status: "completed", answerMarkdown: "Use Ahrefs." },
      sources: [
        {
          id: "s-1",
          observationId: "obs-rec",
          url: "https://guide.test/seo",
          domain: "guide.test",
          title: "SEO Guide",
          position: 1,
        },
      ],
      matches: [
        {
          id: "m-1",
          observationId: "obs-rec",
          name: "OpenSEO",
          domain: "openseo.so",
          own: true,
          mentioned: false,
          cited: false,
          firstMention: null,
        },
      ],
    });

    fetchMock.mockResolvedValueOnce(mockLlm("First action"));
    const first = await generateAiRecommendations({
      projectId: "project",
      runId,
    });
    expect(first.items).toHaveLength(1);
    const reqRaw =
      typeof fetchMock.mock.calls[0]?.[1]?.body === "string"
        ? fetchMock.mock.calls[0][1].body
        : "{}";
    const reqBody: unknown = JSON.parse(reqRaw);
    expect(reqBody).not.toHaveProperty("response_format");

    const doneItem = await updateAiRecommendationStatus({
      projectId: "project",
      id: first.items[0].id,
      status: "done",
    });
    expect(doneItem.status).toBe("done");

    await expect(
      updateAiRecommendationStatus({
        projectId: "other-project",
        id: first.items[0].id,
        status: "open",
      }),
    ).rejects.toThrow("not available");

    fetchMock.mockResolvedValueOnce(mockLlm("Second action"));
    await generateAiRecommendations({ projectId: "project", runId });
    const all = await listAiRecommendations({
      projectId: "project",
      limit: 50,
    });
    expect(
      sort(
        all.items.map((i) => `${i.title}:${i.status}`),
        (a, b) => a.localeCompare(b),
      ),
    ).toEqual(["First action:done", "Second action:open"]);
  });

  it("prefers OPENROUTER_MODEL, sends reasoning_effort=low with max_tokens=6144, and retries on HTTP 400", async () => {
    const values: Record<string, string | undefined> = {
      AI_SENTIMENT_BASE_URL: "https://hetzner-llm.example/v1",
      AI_SENTIMENT_API_KEY: "hz-key",
      AI_SENTIMENT_MODEL: "zai-org/GLM-5.3-Flash",
      OPENROUTER_BASE_URL: "https://primary-llm.example/v1",
      OPENROUTER_API_KEY: "primary-key",
      OPENROUTER_MODEL: "zai-org/GLM-5.3",
    };
    envMocks.getOptionalEnvValue.mockImplementation((k: string) =>
      Promise.resolve(values[k]),
    );

    const config = configuration({
      engines: ["chatgpt"],
      prompts: [{ text: "Best clinic?" }],
    });
    await repo.saveConfiguration(config);
    const runId = "00000000-0000-4000-8000-000000000031";
    await repo.createRun(
      {
        id: runId,
        trackerId: config.tracker.id,
        projectId: "project",
        trigger: "manual",
        status: "completed",
        locationCode: 2840,
        languageCode: "en",
        createdAt: "2026-10-01T12:00:00.000Z",
        completedAt: "2026-10-01T12:01:00.000Z",
      },
      [
        {
          id: "obs-rec-primary",
          runId,
          promptId: config.prompts[0].id,
          engine: "chatgpt",
          branded: false,
        },
      ],
    );
    await repo.persistAnswer({
      observationId: "obs-rec-primary",
      values: { status: "completed", answerMarkdown: "Competitor wins." },
      sources: [],
      matches: [
        {
          id: "m-rec-primary",
          observationId: "obs-rec-primary",
          name: "OpenSEO",
          domain: "openseo.so",
          own: true,
          mentioned: false,
          cited: false,
          firstMention: null,
        },
      ],
    });

    fetchMock
      .mockResolvedValueOnce(
        new Response("unknown field reasoning_effort", { status: 400 }),
      )
      .mockResolvedValueOnce(mockLlm("Retried action"));

    const result = await generateAiRecommendations({
      projectId: "project",
      runId,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].title).toBe("Retried action");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://primary-llm.example/v1/chat/completions",
    );
    const firstBody: unknown = JSON.parse(
      typeof fetchMock.mock.calls[0]?.[1]?.body === "string"
        ? fetchMock.mock.calls[0][1].body
        : "{}",
    );
    expect(firstBody).toMatchObject({
      model: "zai-org/GLM-5.3",
      max_tokens: 6144,
      reasoning_effort: "low",
    });
    const retryBody: unknown = JSON.parse(
      typeof fetchMock.mock.calls[1]?.[1]?.body === "string"
        ? fetchMock.mock.calls[1][1].body
        : "{}",
    );
    expect(retryBody).toMatchObject({
      model: "zai-org/GLM-5.3",
      max_tokens: 6144,
    });
    expect(retryBody).not.toHaveProperty("reasoning_effort");
  });
});
