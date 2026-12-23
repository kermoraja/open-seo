import { describe, expect, it } from "vitest";
import {
  classifyAiTraffic,
  normalizeBotPath,
  normalizeEventTimestamp,
  toStatusClass,
} from "./aiBotClassifier";

describe("aiBotClassifier", () => {
  it("classifies AI bot user agents into the right categories", () => {
    expect(classifyAiTraffic({ userAgent: "Mozilla/5.0 GPTBot/1.2" })).toEqual({
      botName: "GPTBot",
      botCategory: "training",
    });
    expect(
      classifyAiTraffic({
        userAgent: "OAI-SearchBot/1.0 (+https://openai.com)",
      }),
    ).toEqual({ botName: "OAI-SearchBot", botCategory: "search" });
    expect(classifyAiTraffic({ userAgent: "ChatGPT-User/1.0" })).toEqual({
      botName: "ChatGPT-User",
      botCategory: "user_fetch",
    });
    expect(classifyAiTraffic({ userAgent: "ClaudeBot/1.0" })).toEqual({
      botName: "ClaudeBot",
      botCategory: "training",
    });
    expect(classifyAiTraffic({ userAgent: "Perplexity-User/1.0" })).toEqual({
      botName: "Perplexity-User",
      botCategory: "user_fetch",
    });
    expect(classifyAiTraffic({ userAgent: "PerplexityBot/1.0" })).toEqual({
      botName: "PerplexityBot",
      botCategory: "search",
    });
    expect(classifyAiTraffic({ userAgent: "Google-Extended" })).toEqual({
      botName: "Google-Extended",
      botCategory: "training",
    });
    expect(classifyAiTraffic({ userAgent: "Meta-ExternalAgent/1.1" })).toEqual({
      botName: "Meta-ExternalAgent",
      botCategory: "training",
    });
  });

  it("ignores traditional search bots and regular browsers", () => {
    expect(
      classifyAiTraffic({
        userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
      }),
    ).toBeNull();
    expect(
      classifyAiTraffic({ userAgent: "Mozilla/5.0 (compatible; bingbot/2.0)" }),
    ).toBeNull();
    expect(
      classifyAiTraffic({
        userAgent: "Mozilla/5.0 Chrome/130.0 Safari/537.36",
        referrer: "https://www.google.com/search?q=seo",
      }),
    ).toBeNull();
  });

  it("classifies AI referral domains including subdomains", () => {
    expect(
      classifyAiTraffic({
        userAgent: "Mozilla/5.0 Chrome/130.0",
        referrer: "https://chatgpt.com/c/1234",
      }),
    ).toEqual({ botName: "ChatGPT", botCategory: "referral" });
    expect(
      classifyAiTraffic({
        referrer: "https://www.perplexity.ai/search/foo",
      }),
    ).toEqual({ botName: "Perplexity", botCategory: "referral" });
    expect(
      classifyAiTraffic({
        referrer: "https://gemini.google.com/app",
      }),
    ).toEqual({ botName: "Gemini", botCategory: "referral" });
  });

  it("normalizes paths, status classes, and timestamps", () => {
    expect(normalizeBotPath("https://example.com//blog/post/?ref=1#top")).toBe(
      "/blog/post",
    );
    expect(normalizeBotPath("pricing/")).toBe("/pricing");
    expect(normalizeBotPath("/")).toBe("/");
    expect(toStatusClass(200)).toBe("2xx");
    expect(toStatusClass(301)).toBe("3xx");
    expect(toStatusClass(404)).toBe("4xx");
    expect(toStatusClass(502)).toBe("5xx");

    const now = new Date("2026-12-23T12:00:00.000Z");
    expect(normalizeEventTimestamp("2026-12-22T08:00:00.000Z", now)).toEqual({
      day: "2026-12-22",
      occurredAt: "2026-12-22T08:00:00.000Z",
    });
    expect(normalizeEventTimestamp("2020-01-01T00:00:00.000Z", now)).toEqual({
      day: "2026-12-23",
      occurredAt: "2026-12-23T12:00:00.000Z",
    });
  });
});
