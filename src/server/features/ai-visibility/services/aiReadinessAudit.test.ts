import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProject: vi.fn(),
  publicFetch: vi.fn(),
  normalizeAndValidateStartUrl: vi.fn(),
}));

vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: {
    getProject: mocks.getProject,
  },
}));

vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: mocks.publicFetch,
}));

vi.mock("@/server/lib/audit/url-policy", () => ({
  normalizeAndValidateStartUrl: mocks.normalizeAndValidateStartUrl,
}));

import {
  evaluateRobotsForAiBots,
  runAiReadinessAudit,
} from "./aiReadinessAudit";

describe("aiReadinessAudit", () => {
  beforeEach(() => {
    mocks.getProject.mockResolvedValue({
      id: "project",
      domain: "example.com",
    });
    mocks.normalizeAndValidateStartUrl.mockImplementation(
      async (raw: string) => {
        if (raw.includes("127.0.0.1") || raw.includes("169.254.")) {
          throw new Error("Blocked private IP");
        }
        return raw.startsWith("http") ? raw : `https://${raw}/`;
      },
    );
    mocks.publicFetch.mockReset();
  });

  it("evaluates robots.txt rules as allowed, blocked, or no_rule", () => {
    const robots = [
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: OAI-SearchBot",
      "Allow: /",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");

    const rules = evaluateRobotsForAiBots("https://example.com", robots);
    const byBot = new Map(rules.map((r) => [r.botName, r]));

    expect(byBot.get("GPTBot")?.status).toBe("blocked");
    expect(byBot.get("GPTBot")?.matchedAgent).toBe("GPTBot");
    expect(byBot.get("OAI-SearchBot")?.status).toBe("allowed");
    expect(byBot.get("OAI-SearchBot")?.matchedAgent).toBe("OAI-SearchBot");
    expect(byBot.get("PerplexityBot")?.status).toBe("no_rule");
    expect(byBot.get("PerplexityBot")?.matchedAgent).toBe("*");
  });

  it("rejects HTML soft-404 responses for llms.txt and blocks SSRF redirects", async () => {
    mocks.publicFetch.mockImplementation(async (url: string) => {
      if (url.endsWith("/robots.txt")) {
        return new Response("User-agent: GPTBot\nDisallow: /\n", {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      if (url.endsWith("/llms.txt")) {
        return new Response("<!doctype html><html><body>SPA</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/secret" },
      });
    });

    const audit = await runAiReadinessAudit({ projectId: "project" });
    expect(audit.robotsTxt.exists).toBe(true);
    expect(audit.llmsTxt.exists).toBe(false);
    expect(audit.llmsTxt.note).toMatch(/HTML/i);
    expect(audit.llmsFullTxt.exists).toBe(false);
    expect(audit.llmsFullTxt.note).toMatch(/blocked/i);
    expect(audit.botRules.find((r) => r.botName === "GPTBot")?.status).toBe(
      "blocked",
    );
  });
});
