import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

// One tracker per project. Brand name, domain and competitors come from the
// project and its competitors when each answer is matched.
export const aiTrackers = sqliteTable(
  "ai_trackers",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    chatgpt: integer("chatgpt", { mode: "boolean" }).notNull().default(true),
    gemini: integer("gemini", { mode: "boolean" }).notNull().default(false),
    claude: integer("claude", { mode: "boolean" }).notNull().default(false),
    perplexity: integer("perplexity", { mode: "boolean" })
      .notNull()
      .default(false),
    googleAiOverview: integer("google_ai_overview", { mode: "boolean" })
      .notNull()
      .default(false),
    googleAiMode: integer("google_ai_mode", { mode: "boolean" })
      .notNull()
      .default(false),
    locationCode: integer("location_code").notNull().default(2840),
    languageCode: text("language_code").notNull().default("en"),
    scheduleInterval: text("schedule_interval", {
      enum: ["daily", "weekly", "monthly"],
    })
      .notNull()
      .default("weekly"),
    nextCheckAt: text("next_check_at"),
    lastSkipReason: text("last_skip_reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("ai_trackers_project_idx").on(t.projectId),
    index("ai_trackers_due_idx").on(t.enabled, t.nextCheckAt),
  ],
);

// Prompt text never changes: an edit archives the prompt and adds a new one,
// so stored answers always belong to the exact text they were collected for.
export const aiPrompts = sqliteTable(
  "ai_prompts",
  {
    id: text("id").primaryKey(),
    trackerId: text("tracker_id")
      .notNull()
      .references(() => aiTrackers.id, { onDelete: "cascade" }),
    topic: text("topic").notNull(),
    text: text("text").notNull(),
    paused: integer("paused", { mode: "boolean" }).notNull().default(false),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("ai_prompts_tracker_idx").on(t.trackerId)],
);

// A partial unique index allows one queued or running check per tracker, like
// rank_check_runs. A failed INSERT is the "already running" signal.
export const aiRuns = sqliteTable(
  "ai_runs",
  {
    id: text("id").primaryKey(),
    trackerId: text("tracker_id")
      .notNull()
      .references(() => aiTrackers.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    trigger: text("trigger", {
      enum: ["baseline", "scheduled", "manual"],
    }).notNull(),
    status: text("status", {
      enum: ["queued", "running", "completed", "partial", "failed"],
    })
      .notNull()
      .default("queued"),
    locationCode: integer("location_code").notNull(),
    languageCode: text("language_code").notNull(),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
  },
  (t) => [
    index("ai_runs_project_created_idx").on(t.projectId, t.createdAt),
    uniqueIndex("ai_runs_one_active_idx")
      .on(t.trackerId)
      .where(sql`${t.status} IN ('queued', 'running')`),
  ],
);

// One answer per prompt and engine in a run. Rows are created pending when the
// run starts, so the run's size is its row count.
export const aiObservations = sqliteTable(
  "ai_observations",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => aiRuns.id, { onDelete: "cascade" }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => aiPrompts.id, { onDelete: "cascade" }),
    engine: text("engine", {
      enum: [
        "chatgpt",
        "gemini",
        "google_ai_overview",
        "google_ai_mode",
        "claude",
        "perplexity",
      ],
    }).notNull(),
    // Whether the prompt names the project's own brand when the run started.
    branded: integer("branded", { mode: "boolean" }).notNull(),
    status: text("status", { enum: ["pending", "completed", "failed"] })
      .notNull()
      .default("pending"),
    collectedAt: text("collected_at"),
    // Null on a completed row means the engine gave no answer.
    answerMarkdown: text("answer_markdown"),
    error: text("error"),
  },
  (t) => [
    uniqueIndex("ai_observations_run_prompt_engine_idx").on(
      t.runId,
      t.promptId,
      t.engine,
    ),
    index("ai_observations_prompt_idx").on(t.promptId),
  ],
);

// Pages an answer cites, in the engine's order.
export const aiSources = sqliteTable(
  "ai_sources",
  {
    id: text("id").primaryKey(),
    observationId: text("observation_id")
      .notNull()
      .references(() => aiObservations.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    domain: text("domain").notNull(),
    title: text("title"),
    position: integer("position").notNull(),
  },
  (t) => [index("ai_sources_observation_idx").on(t.observationId)],
);

// Each brand's result in one answer. Name and domain are copied from the
// project when the answer is matched, so later edits never rewrite history.
export const aiMatches = sqliteTable(
  "ai_matches",
  {
    id: text("id").primaryKey(),
    observationId: text("observation_id")
      .notNull()
      .references(() => aiObservations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    domain: text("domain").notNull(),
    own: integer("own", { mode: "boolean" }).notNull(),
    mentioned: integer("mentioned", { mode: "boolean" }).notNull(),
    cited: integer("cited", { mode: "boolean" }).notNull(),
    // Character offset of the first mention in the answer's plain text.
    firstMention: integer("first_mention"),
    sentiment: text("sentiment", {
      enum: ["positive", "neutral", "negative"],
    }),
    sentimentScore: integer("sentiment_score"),
    sentimentSummary: text("sentiment_summary"),
    sentimentAnalyzedAt: text("sentiment_analyzed_at"),
  },
  (t) => [
    uniqueIndex("ai_matches_observation_domain_idx").on(
      t.observationId,
      t.domain,
    ),
  ],
);

// On-demand contact & authority enrichment for cited third-party sources.
export const aiSourceEnrichment = sqliteTable(
  "ai_source_enrichment",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    url: text("url"),
    domainRank: integer("domain_rank"),
    referringDomains: integer("referring_domains"),
    authorName: text("author_name"),
    contactEmail: text("contact_email"),
    contactUrl: text("contact_url"),
    socialLinksJson: text("social_links_json"),
    notes: text("notes"),
    outreachStatus: text("outreach_status", {
      enum: ["none", "to_contact", "contacted", "listed", "ignored"],
    })
      .notNull()
      .default("none"),
    enrichedAt: text("enriched_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("ai_source_enrichment_project_domain_idx").on(
      t.projectId,
      t.domain,
    ),
  ],
);

// LLM-generated GEO/AEO recommendations grounded in a tracking run.
export const aiRecommendations = sqliteTable(
  "ai_recommendations",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => aiRuns.id, { onDelete: "set null" }),
    category: text("category", {
      enum: ["outreach", "content", "sentiment", "citation"],
    }).notNull(),
    priority: text("priority", {
      enum: ["high", "medium", "low"],
    }).notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    targetTopic: text("target_topic"),
    targetUrl: text("target_url"),
    evidenceJson: text("evidence_json"),
    status: text("status", {
      enum: ["open", "done", "dismissed"],
    })
      .notNull()
      .default("open"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("ai_recommendations_project_created_idx").on(
      t.projectId,
      t.createdAt,
    ),
    index("ai_recommendations_project_status_idx").on(t.projectId, t.status),
  ],
);

// Project-scoped ingest API keys for POST /api/v1/ai-bots/ingest (SHA-256 hash only).
export const aiBotKeys = sqliteTable(
  "ai_bot_keys",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    keyHash: text("key_hash").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    createdAt: text("created_at").notNull(),
    revokedAt: text("revoked_at"),
  },
  (t) => [
    index("ai_bot_keys_project_idx").on(t.projectId),
    uniqueIndex("ai_bot_keys_hash_idx").on(t.keyHash),
  ],
);

// Daily rolled-up AI crawler & referral traffic per path and status class.
export const aiBotDailyStats = sqliteTable(
  "ai_bot_daily_stats",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    botName: text("bot_name").notNull(),
    botCategory: text("bot_category", {
      enum: ["training", "search", "user_fetch", "referral"],
    }).notNull(),
    path: text("path").notNull(),
    statusClass: text("status_class", {
      enum: ["2xx", "3xx", "4xx", "5xx"],
    }).notNull(),
    hits: integer("hits").notNull().default(0),
  },
  (t) => [
    uniqueIndex("ai_bot_daily_stats_uniq_idx").on(
      t.projectId,
      t.day,
      t.botName,
      t.path,
      t.statusClass,
    ),
    index("ai_bot_daily_stats_project_day_idx").on(t.projectId, t.day),
  ],
);

// Recent raw AI bot and referral events (retained for 14 days).
export const aiBotRecentEvents = sqliteTable(
  "ai_bot_recent_events",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    botName: text("bot_name").notNull(),
    botCategory: text("bot_category", {
      enum: ["training", "search", "user_fetch", "referral"],
    }).notNull(),
    path: text("path").notNull(),
    statusCode: integer("status_code").notNull(),
    referrer: text("referrer"),
    userAgent: text("user_agent"),
    occurredAt: text("occurred_at").notNull(),
  },
  (t) => [
    index("ai_bot_recent_events_project_occurred_idx").on(
      t.projectId,
      t.occurredAt,
    ),
  ],
);
