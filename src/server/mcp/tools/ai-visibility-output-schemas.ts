import { z } from "zod";
import { PromptResearchStage } from "@/shared/ai-visibility";
import { aiEngineSchema as engine } from "@/types/schemas/ai-visibility";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { aiSourceEnrichmentOutput } from "./ai-visibility-outreach-output-schemas";

const text = z.string();
const nullableText = text.nullable();
const count = z.number().int().nonnegative();
const money = z.number().nonnegative();
const flag = z.boolean();
const coverage = z.looseObject({
  expected: count,
  completed: count,
  failed: count,
  pending: count,
});
export const aiRunOutput = z.looseObject({
  id: text,
  failureNotice: z.looseObject({ title: text, detail: text }).nullable(),
  status: z.enum(["queued", "running", "completed", "partial", "failed"]),
  trigger: z.enum(["baseline", "scheduled", "manual"]),
  ...coverage.shape,
  createdAt: text,
  completedAt: nullableText,
  pollAfterSeconds: count,
});
export const aiTrackerOutput = z.looseObject({
  configured: flag,
  providerConfigured: flag,
  sentimentConfigured: flag.optional(),
  tracker: z
    .looseObject({
      id: text,
      projectId: text,
      enabled: flag,
      locationCode: count,
      languageCode: text,
      scheduleInterval: text,
      nextCheckAt: nullableText,
      lastSkipReason: nullableText,
      createdAt: text,
    })
    .nullable(),
  topics: z.array(text),
  prompts: z.array(
    z.looseObject({
      id: text,
      text,
      topic: text,
      paused: flag,
      archived: flag,
      branded: flag,
      hasResults: flag,
    }),
  ),
  brands: z.array(z.looseObject({ name: text, domain: text, own: flag })),
  engines: z.array(engine),
  capabilities: z.array(
    z.looseObject({
      engine,
      label: text,
      unsupportedLocationCodes: z.array(count),
      maxPromptLength: count,
      note: text,
      modelApi: flag,
    }),
  ),
  recentRuns: z.array(aiRunOutput),
});
export const aiCostOutput = z.looseObject({
  promptCount: count,
  engineCount: count,
  observations: count,
  providerCostUsd: money,
  costUsd: money,
  costCredits: money,
  runNowCostUsd: money,
  baselineCostUsd: money.nullable(),
  runNowCostCredits: money,
  scheduleInterval: text,
  checksPerMonth: count,
  monthlyCostUsd: money,
  currency: z.literal("USD"),
  warnings: z.array(text),
});
const observation = z.looseObject({
  id: text,
  runId: text,
  promptId: text,
  prompt: text,
  topic: text,
  branded: flag,
  engine,
  status: z.enum(["pending", "completed", "failed"]),
  brands: z.array(
    z.looseObject({
      name: text,
      domain: text,
      own: flag,
      mentioned: flag,
      cited: flag,
      firstMention: count.nullable(),
      sentiment: z.enum(["positive", "neutral", "negative"]).nullable(),
      sentimentScore: z.number().int().min(-100).max(100).nullable(),
      sentimentSummary: nullableText,
    }),
  ),
  answerStatus: z.enum(["answered", "no_answer"]).nullable(),
  citationCount: count,
  collectedAt: nullableText,
  error: nullableText,
});
export const aiResultsOutput = z.looseObject({
  runId: nullableText,
  run: aiRunOutput.nullable(),
  rows: z.array(observation),
  totalCount: count,
  nextCursor: nullableText,
  summaries: z.array(
    z.looseObject({
      name: text,
      domain: text,
      own: flag,
      answers: count,
      mentions: count,
      citations: count,
      positionTotal: count,
      positionCount: count,
      positiveCount: count,
      neutralCount: count,
      negativeCount: count,
      sentimentScoreTotal: z.number(),
      sentimentScoreCount: count,
      visibilityScore: z.number().min(0).max(100).nullable(),
    }),
  ),
  coverage: coverage.extend({ noAnswer: count }),
  appliedFilters: z.looseObject({
    topic: text.optional(),
    engines: z.array(engine).optional(),
    competitorGap: flag,
    branded: text,
  }),
  truncated: flag,
});
export const aiAnswerOutput = z.looseObject({
  observation,
  answerText: nullableText,
  answerMarkdown: nullableText,
  sources: z.array(
    z.looseObject({
      url: text,
      domain: text,
      title: nullableText,
      position: count,
    }),
  ),
  mentions: z.array(
    z.looseObject({
      domain: text,
      spans: z.array(z.looseObject({ start: count, end: count })),
    }),
  ),
  requestedLocationCode: count,
  requestedLanguageCode: text,
  truncated: flag,
});
export const aiSourcesOutput = z.looseObject({
  runId: nullableText,
  rows: z.array(
    z.looseObject({
      key: text,
      url: nullableText,
      domain: text,
      title: nullableText,
      ownership: z.enum(["own", "competitor", "other"]),
      answerCount: count,
      promptCount: count,
      promptIds: z.array(text),
      engines: z.array(z.looseObject({ engine, answerCount: count })),
      observationIds: z.array(text),
      truncated: flag,
      enrichment: aiSourceEnrichmentOutput.nullable().optional(),
    }),
  ),
  totalCount: count,
  nextCursor: nullableText,
  coverage: coverage.extend({ noAnswer: count }),
  appliedFilters: aiResultsOutput.shape.appliedFilters.extend({
    ownership: z.enum(["all", "own", "competitor", "other"]),
  }),
  groupBy: z.enum(["url", "domain"]),
  truncated: flag,
});
const rate = z.number().min(0).max(100).nullable();
const trendCoverage = z.looseObject({
  runs: count,
  expected: count,
  answered: count,
  noAnswer: count,
  failed: count,
});
const trendPeriod = z.looseObject({
  start: text,
  end: text,
  coverage: trendCoverage,
});
const trendMetric = z.looseObject({
  current: rate,
  previous: rate,
  change: z.number().min(-100).max(100).nullable(),
  matchedCells: count,
  currentCells: count,
  previousCells: count,
});
export const aiTrendOutput = z.looseObject({
  days: count,
  comparison: z.enum([
    "comparable",
    "incomplete",
    "scope_changed",
    "no_previous",
    "no_data",
  ]),
  current: trendPeriod,
  previous: trendPeriod,
  mentions: trendMetric,
  citations: trendMetric,
  visibilityScore: trendMetric,
  sentiment: z.looseObject({
    currentScore: z.number().min(-100).max(100).nullable(),
    positive: count,
    neutral: count,
    negative: count,
    analyzed: count,
  }),
  brandShares: z.array(
    z.looseObject({
      domain: text,
      name: text,
      own: flag,
      latestShare: rate,
      series: z.array(
        z.looseObject({
          runId: text,
          createdAt: text,
          share: rate,
          mentions: count,
        }),
      ),
    }),
  ),
  engines: z.array(
    z.looseObject({ engine, mentions: trendMetric, citations: trendMetric }),
  ),
  runs: z.array(
    z.looseObject({
      runId: text,
      createdAt: text,
      mentionRate: rate,
      citationRate: rate,
      visibilityScore: rate,
      shareOfVoice: rate,
      coverage: trendCoverage,
    }),
  ),
});
export const aiExportOutput = z.looseObject({
  url: text,
  expiresAt: text,
  format: z.enum(["json", "csv"]),
});
export const aiSentimentBackfillOutput = z.looseObject({
  runId: text,
  analyzed: count,
  skipped: count,
  failed: count,
  remaining: count,
});

// A root object keeps MCP's output contract compatible with SDK clients while
// retaining a concrete schema for every successful payload and safe error.
export function aiToolOutput<T extends z.ZodType>(data: T) {
  return z
    .looseObject({
      status: z.enum(["success", "error"]),
      data: data.optional(),
      code: text.optional(),
      message: text.optional(),
      recovery: text.optional(),
      runId: text.optional(),
      ...optionalMetaOutputSchema,
    })
    .superRefine((value, ctx) => {
      if (value.status === "success" && value.data === undefined)
        ctx.addIssue({
          code: "custom",
          message: "Success requires data",
          path: ["data"],
        });
      if (
        value.status === "error" &&
        (!value.code || !value.message || !value.recovery)
      )
        ctx.addIssue({
          code: "custom",
          message: "Error requires code, message, and recovery",
        });
    });
}
export const aiPromptResearchOutput = z.looseObject({
  running: flag,
  stage: z.enum(PromptResearchStage).optional(),
  partial: flag,
  keyword: text,
  prompts: z.array(
    z.looseObject({
      text,
      variants: z
        .array(text)
        .describe("Near-duplicate prompts merged into this one."),
      sources: z.array(
        z.looseObject({
          domain: text,
          url: text,
          title: nullableText,
          own: flag,
        }),
      ),
      ownDomainCited: flag,
      brandMentioned: flag,
      tracked: flag,
    }),
  ),
});
