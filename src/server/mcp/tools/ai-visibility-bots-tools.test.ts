import { beforeEach, describe, expect, it, vi } from "vitest";
import { McpServer } from "@modelcontextprotocol/server";
import { AiVisibilityError } from "@/server/features/ai-visibility/services/aiVisibilityErrors";
import { createOpenSeoMcpServer } from "@/server/mcp/server";
import * as definitions from "./ai-visibility-bots-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  service: {
    getBotAnalytics: vi.fn(),
    checkAiReadiness: vi.fn(),
  },
}));

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: vi.fn(),
  DurableObject: class {
    kind = "mock";
  },
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: mocks.authorize },
}));
vi.mock("@/server/features/ai-visibility/services/AiVisibilityService", () => ({
  AiVisibilityService: mocks.service,
}));

const projectId = "00000000-0000-4000-8000-000000000001";
const runId = "00000000-0000-4000-8000-000000000002";
const context = makeToolContext();

const botAnalytics = {
  days: 30 as const,
  startDay: "2026-11-24",
  endDay: "2026-12-23",
  ingestUrl: "https://open-seo.test/api/v1/ai-bots/ingest",
  runId,
  projectDomain: "example.com",
  summary: {
    totalBotHits: 12,
    searchFetchHits: 8,
    trainingHits: 4,
    referralHits: 3,
    errorHits: 1,
    errorRate: 8.33,
    uniquePaths: 4,
  },
  daily: [
    {
      day: "2026-12-23",
      searchFetch: 8,
      training: 4,
      referral: 3,
      errors: 1,
      total: 15,
    },
  ],
  byBot: [
    {
      botName: "OAI-SearchBot",
      botCategory: "search" as const,
      hits: 8,
      errorHits: 1,
      uniquePaths: 3,
    },
  ],
  topPaths: [
    {
      path: "/pricing",
      hits: 6,
      errorHits: 0,
      bots: ["OAI-SearchBot"],
      statusClasses: { "2xx": 6 },
    },
  ],
  errorPaths: [
    {
      path: "/missing",
      hits: 1,
      errorHits: 1,
      bots: ["OAI-SearchBot"],
      statusClasses: { "4xx": 1 },
    },
  ],
  recentEvents: [
    {
      id: "evt_1",
      botName: "OAI-SearchBot",
      botCategory: "search" as const,
      path: "/pricing",
      statusCode: 200,
      referrer: null,
      userAgent: "OAI-SearchBot/1.0",
      occurredAt: "2026-12-23T10:00:00.000Z",
    },
  ],
  crawledVsCited: [
    {
      path: "/pricing",
      crawlerHits: 6,
      citationCount: 2,
      bots: ["OAI-SearchBot"],
      status: "crawled_and_cited" as const,
    },
    {
      path: "/docs",
      crawlerHits: 2,
      citationCount: 0,
      bots: ["GPTBot"],
      status: "crawled_not_cited" as const,
    },
  ],
};

const readinessAudit = {
  checkedAt: "2026-12-23T10:00:00.000Z",
  domain: "example.com",
  origin: "https://example.com",
  robotsTxt: {
    url: "https://example.com/robots.txt",
    exists: true,
    statusCode: 200,
    sizeBytes: 120,
    preview: "User-agent: GPTBot\nDisallow: /",
    note: null,
  },
  llmsTxt: {
    url: "https://example.com/llms.txt",
    exists: true,
    statusCode: 200,
    sizeBytes: 250,
    preview: "# Example",
    note: null,
  },
  llmsFullTxt: {
    url: "https://example.com/llms-full.txt",
    exists: false,
    statusCode: 404,
    sizeBytes: null,
    preview: null,
    note: "Not found",
  },
  botRules: [
    {
      botName: "OAI-SearchBot",
      category: "search" as const,
      operator: "OpenAI",
      status: "allowed" as const,
      matchedAgent: "OAI-SearchBot",
    },
    {
      botName: "GPTBot",
      category: "training" as const,
      operator: "OpenAI",
      status: "blocked" as const,
      matchedAgent: "GPTBot",
    },
  ],
};

beforeEach(() => {
  mocks.authorize.mockResolvedValue({ id: projectId, domain: "example.com" });
  mocks.service.getBotAnalytics.mockResolvedValue(botAnalytics);
  mocks.service.checkAiReadiness.mockResolvedValue(readinessAudit);
});

describe("AI visibility bot and readiness MCP tools", () => {
  it("registers the bot analytics and AI readiness tools in MCP", () => {
    const register = vi.spyOn(McpServer.prototype, "registerTool");
    createOpenSeoMcpServer({ openSeoAuth: context.auth });
    for (const tool of Object.values(definitions)) {
      expect(register.mock.calls.some(([name]) => name === tool.name)).toBe(
        true,
      );
    }
    register.mockRestore();
  });

  it("forwards baseUrl and summarizes bot hits and crawled-vs-cited counts", async () => {
    const result = await definitions.getAiBotAnalyticsTool.handler(
      { projectId, days: 30, runId },
      context,
    );

    expect(mocks.service.getBotAnalytics).toHaveBeenCalledWith(
      { projectId, days: 30, runId },
      context.auth.baseUrl,
    );
    expect(
      definitions.getAiBotAnalyticsTool.config.outputSchema.safeParse(
        result.structuredContent,
      ).success,
    ).toBe(true);
    expect(textContent(result)).toContain("12 bot hits");
    expect(textContent(result)).toContain(
      "Crawled vs cited: 1 both, 1 crawled not cited, 0 cited not crawled.",
    );
  });

  it("summarizes AI readiness files and blocked bots", async () => {
    const result = await definitions.checkAiReadinessTool.handler(
      { projectId },
      context,
    );

    expect(mocks.service.checkAiReadiness).toHaveBeenCalledWith({ projectId });
    expect(
      definitions.checkAiReadinessTool.config.outputSchema.safeParse(
        result.structuredContent,
      ).success,
    ).toBe(true);
    expect(textContent(result)).toContain("llms.txt found");
    expect(textContent(result)).toContain("Blocked bots (1): training: GPTBot");
  });

  it("returns domain recovery guidance when AI readiness lacks a domain", async () => {
    mocks.service.checkAiReadiness.mockRejectedValueOnce(
      new AiVisibilityError(
        "DOMAIN_REQUIRED",
        "Set a website domain on this project before checking AI readiness.",
      ),
    );

    const result = await definitions.checkAiReadinessTool.handler(
      { projectId },
      context,
    );

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      status: "error",
      code: "DOMAIN_REQUIRED",
    });
    expect(textContent(result)).toContain("save_project_website_setup");
  });
});
