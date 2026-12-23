import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  analyzeRunSentiment,
  parseSentimentResponse,
} from "./aiVisibilitySentiment";
import { configuration } from "./aiVisibilityTestFixtures";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const envMocks = vi.hoisted(() => ({
  getOptionalEnvValue: vi.fn(),
  isEveryAppServerAuthMode: vi.fn(),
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
  envMocks.isEveryAppServerAuthMode.mockResolvedValue(false);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseSentimentResponse", () => {
  it("parses fenced JSON, normalizes domains, clamps scores, and drops unknown domains", () => {
    const raw = [
      "Here is the analysis:",
      "```json",
      JSON.stringify({
        results: [
          {
            domain: "WWW.OpenSEO.so",
            sentiment: "Positive",
            score: 140,
            summary: "Strongly recommended for SEO.",
          },
          {
            domain: "hallucinated.example",
            sentiment: "negative",
            score: -80,
          },
        ],
      }),
      "```",
    ].join("\n");

    expect(parseSentimentResponse(raw, ["openseo.so"])).toEqual([
      {
        domain: "openseo.so",
        sentiment: "positive",
        score: 100,
        summary: "Strongly recommended for SEO.",
      },
    ]);
  });

  it("returns empty array on malformed JSON", () => {
    expect(parseSentimentResponse("not valid json", ["openseo.so"])).toEqual(
      [],
    );
  });
});

describe("analyzeRunSentiment", () => {
  it("prefers AI_SENTIMENT_* env vars, omits strict json_schema, and persists to DB", async () => {
    const values: Record<string, string | undefined> = {
      AI_SENTIMENT_BASE_URL: "https://hetzner-llm.example/v1",
      AI_SENTIMENT_API_KEY: "hz-key",
      AI_SENTIMENT_MODEL: "qwen2.5-14b-instruct",
      OPENROUTER_API_KEY: "or-key",
    };
    envMocks.getOptionalEnvValue.mockImplementation((k: string) =>
      Promise.resolve(values[k]),
    );
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  results: [
                    {
                      domain: "openseo.so",
                      sentiment: "positive",
                      score: 75,
                      summary: "Praised for open-source SEO.",
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const config = configuration({
      engines: ["chatgpt"],
      prompts: [{ text: "Best SEO tool?" }],
    });
    await repo.saveConfiguration(config);
    const runId = "00000000-0000-4000-8000-000000000010";
    const promptId = config.prompts[0].id;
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
          id: "obs-1",
          runId,
          promptId,
          engine: "chatgpt",
          branded: false,
        },
      ],
    );
    await repo.persistAnswer({
      observationId: "obs-1",
      values: {
        status: "completed",
        answerMarkdown: "OpenSEO is a great open-source SEO platform.",
      },
      sources: [],
      matches: [
        {
          id: "m-1",
          observationId: "obs-1",
          name: "OpenSEO",
          domain: "openseo.so",
          own: true,
          mentioned: true,
          cited: false,
          firstMention: 0,
        },
      ],
    });

    const result = await analyzeRunSentiment({
      projectId: "project",
      runId,
      limit: 30,
    });

    expect(result).toEqual({
      runId,
      analyzed: 1,
      skipped: 0,
      failed: 0,
      remaining: 0,
    });
    const call = fetchMock.mock.calls[0];
    expect(call).toBeDefined();
    expect(call[0]).toBe("https://hetzner-llm.example/v1/chat/completions");
    const rawBody = typeof call[1]?.body === "string" ? call[1].body : "{}";
    const reqBody: unknown = JSON.parse(rawBody);
    expect(reqBody).toMatchObject({
      model: "qwen2.5-14b-instruct",
      max_tokens: 1536,
      reasoning_effort: "low",
    });
    expect(reqBody).not.toHaveProperty("response_format");

    const evidence = await repo.getEvidence(["obs-1"]);
    expect(evidence.matches[0]).toMatchObject({
      sentiment: "positive",
      sentimentScore: 75,
      sentimentSummary: "Praised for open-source SEO.",
    });
  });
});
