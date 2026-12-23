import { z } from "zod";

const text = z.string();
const nullableText = text.nullable();
const count = z.number().int().nonnegative();
const flag = z.boolean();

const botCategory = z.enum(["training", "search", "user_fetch", "referral"]);

const botPathRow = z.looseObject({
  path: text,
  hits: count,
  errorHits: count,
  bots: z.array(text),
  statusClasses: z.looseObject({
    "2xx": count.optional(),
    "3xx": count.optional(),
    "4xx": count.optional(),
    "5xx": count.optional(),
  }),
});

export const aiBotAnalyticsOutput = z.looseObject({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  startDay: text,
  endDay: text,
  ingestUrl: text,
  runId: nullableText,
  projectDomain: nullableText,
  summary: z.looseObject({
    totalBotHits: count,
    searchFetchHits: count,
    trainingHits: count,
    referralHits: count,
    errorHits: count,
    errorRate: z.number().min(0).max(100).nullable(),
    uniquePaths: count,
  }),
  daily: z.array(
    z.looseObject({
      day: text,
      searchFetch: count,
      training: count,
      referral: count,
      errors: count,
      total: count,
    }),
  ),
  byBot: z.array(
    z.looseObject({
      botName: text,
      botCategory,
      hits: count,
      errorHits: count,
      uniquePaths: count,
    }),
  ),
  topPaths: z.array(botPathRow),
  errorPaths: z.array(botPathRow),
  recentEvents: z.array(
    z.looseObject({
      id: text,
      botName: text,
      botCategory,
      path: text,
      statusCode: z.number().int(),
      referrer: nullableText,
      userAgent: nullableText,
      occurredAt: text,
    }),
  ),
  crawledVsCited: z.array(
    z.looseObject({
      path: text,
      crawlerHits: count,
      citationCount: count,
      bots: z.array(text),
      status: z.enum([
        "crawled_and_cited",
        "crawled_not_cited",
        "cited_not_crawled",
      ]),
    }),
  ),
});

const aiReadinessFileStatus = z.looseObject({
  url: text,
  exists: flag,
  statusCode: z.number().int().nullable(),
  sizeBytes: count.nullable(),
  preview: nullableText,
  note: nullableText,
});

const aiReadinessBotRule = z.looseObject({
  botName: text,
  category: z.enum(["training", "search", "user_fetch"]),
  operator: text,
  status: z.enum(["allowed", "blocked", "no_rule"]),
  matchedAgent: nullableText,
});

export const aiReadinessAuditOutput = z.looseObject({
  checkedAt: text,
  domain: text,
  origin: text,
  robotsTxt: aiReadinessFileStatus,
  llmsTxt: aiReadinessFileStatus,
  llmsFullTxt: aiReadinessFileStatus,
  botRules: z.array(aiReadinessBotRule),
});
