import { describe, expect, it } from "vitest";
import type { AiObservationRow } from "@/shared/ai-visibility";
import {
  computeVisibilityScore,
  summarizeAiBrands,
  summarizeAiTopics,
} from "./ai-visibility-results";

function makeRow(overrides: Partial<AiObservationRow> = {}): AiObservationRow {
  return {
    id: "obs-1",
    runId: "run-1",
    promptId: "p-1",
    prompt: "Best SEO tool?",
    topic: "SEO",
    branded: false,
    engine: "chatgpt",
    status: "completed",
    answerStatus: "answered",
    citationCount: 0,
    collectedAt: "2026-10-01T00:00:00.000Z",
    error: null,
    brands: [],
    ...overrides,
  };
}

describe("computeVisibilityScore", () => {
  it("scores absent, cited-only, mention rank, and mention+citation", () => {
    expect(
      computeVisibilityScore({
        mentioned: false,
        cited: false,
        position: null,
      }),
    ).toBe(0);
    expect(
      computeVisibilityScore({ mentioned: false, cited: true, position: null }),
    ).toBe(20);
    expect(
      computeVisibilityScore({ mentioned: true, cited: false, position: 1 }),
    ).toBe(80);
    expect(
      computeVisibilityScore({ mentioned: true, cited: false, position: 5 }),
    ).toBe(60);
    expect(
      computeVisibilityScore({ mentioned: true, cited: true, position: 1 }),
    ).toBe(100);
  });
});

describe("summarizeAiBrands & summarizeAiTopics", () => {
  it("aggregates sentiment and visibilityScore per brand and groups non-branded topics weakest first", () => {
    const rows: AiObservationRow[] = [
      makeRow({
        id: "obs-1",
        promptId: "p-1",
        topic: "Strong",
        brands: [
          {
            name: "OpenSEO",
            domain: "openseo.so",
            own: true,
            mentioned: true,
            cited: true,
            firstMention: 0,
            sentiment: "positive",
            sentimentScore: 80,
            sentimentSummary: "Great tool",
          },
          {
            name: "Ahrefs",
            domain: "ahrefs.com",
            own: false,
            mentioned: true,
            cited: false,
            firstMention: 20,
            sentiment: "neutral",
            sentimentScore: 0,
            sentimentSummary: null,
          },
        ],
      }),
      makeRow({
        id: "obs-2",
        promptId: "p-2",
        topic: "Weak",
        brands: [
          {
            name: "OpenSEO",
            domain: "openseo.so",
            own: true,
            mentioned: false,
            cited: false,
            firstMention: null,
            sentiment: null,
            sentimentScore: null,
            sentimentSummary: null,
          },
          {
            name: "Ahrefs",
            domain: "ahrefs.com",
            own: false,
            mentioned: true,
            cited: false,
            firstMention: 0,
            sentiment: "negative",
            sentimentScore: -40,
            sentimentSummary: "Expensive",
          },
        ],
      }),
      makeRow({
        id: "obs-3",
        promptId: "p-3",
        topic: "Weak",
        branded: true,
        brands: [
          {
            name: "OpenSEO",
            domain: "openseo.so",
            own: true,
            mentioned: true,
            cited: true,
            firstMention: 0,
            sentiment: "positive",
            sentimentScore: 100,
            sentimentSummary: null,
          },
        ],
      }),
    ];

    const brands = summarizeAiBrands(rows);
    expect(brands[0]).toMatchObject({
      domain: "openseo.so",
      visibilityScore: 66.7,
      positiveCount: 2,
      neutralCount: 0,
      negativeCount: 0,
      sentimentScoreTotal: 180,
      sentimentScoreCount: 2,
    });

    const topics = summarizeAiTopics(rows, ["chatgpt"]);
    expect(topics.map((t) => t.topic)).toEqual(["Weak", "Strong"]);
    expect(topics[0]).toMatchObject({
      topic: "Weak",
      promptCount: 1,
      shareOfVoice: 0,
      visibilityScore: 0,
      sentimentScore: null,
    });
    expect(topics[1]).toMatchObject({
      topic: "Strong",
      promptCount: 1,
      shareOfVoice: 50,
      visibilityScore: 100,
      sentimentScore: 80,
    });
  });
});
