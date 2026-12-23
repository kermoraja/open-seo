export type AiBotCategory = "training" | "search" | "user_fetch" | "referral";

export type AiBotStatusClass = "2xx" | "3xx" | "4xx" | "5xx";

export type AiBotRuleStatus = "allowed" | "blocked" | "no_rule";

export type AiCrawledVsCitedStatus =
  | "crawled_and_cited"
  | "crawled_not_cited"
  | "cited_not_crawled";

export const AI_BOT_CATEGORY_LABELS: Record<AiBotCategory, string> = {
  search: "Search",
  user_fetch: "User fetch",
  training: "Training",
  referral: "Referral",
};

export interface AiBotDirectoryEntry {
  name: string;
  category: Exclude<AiBotCategory, "referral">;
  operator: string;
}

// Known AI crawlers audited in robots.txt and displayed in Bot Analytics.
// General search engines (Googlebot, Bingbot) are intentionally excluded.
export const AI_BOT_DIRECTORY: readonly AiBotDirectoryEntry[] = [
  { name: "GPTBot", category: "training", operator: "OpenAI" },
  { name: "OAI-SearchBot", category: "search", operator: "OpenAI" },
  { name: "ChatGPT-User", category: "user_fetch", operator: "OpenAI" },
  { name: "ClaudeBot", category: "training", operator: "Anthropic" },
  { name: "Claude-Web", category: "user_fetch", operator: "Anthropic" },
  { name: "Claude-User", category: "user_fetch", operator: "Anthropic" },
  { name: "anthropic-ai", category: "training", operator: "Anthropic" },
  { name: "PerplexityBot", category: "search", operator: "Perplexity" },
  { name: "Perplexity-User", category: "user_fetch", operator: "Perplexity" },
  { name: "Google-Extended", category: "training", operator: "Google" },
  { name: "Applebot-Extended", category: "training", operator: "Apple" },
  { name: "Bytespider", category: "training", operator: "ByteDance" },
  { name: "CCBot", category: "training", operator: "Common Crawl" },
  { name: "Meta-ExternalAgent", category: "training", operator: "Meta" },
  { name: "Grok", category: "search", operator: "xAI" },
  { name: "Amazonbot", category: "search", operator: "Amazon" },
  { name: "cohere-ai", category: "training", operator: "Cohere" },
  { name: "Diffbot", category: "training", operator: "Diffbot" },
];

export interface AiReferralDomainEntry {
  domain: string;
  name: string;
}

export const AI_REFERRAL_DOMAINS: readonly AiReferralDomainEntry[] = [
  { domain: "chatgpt.com", name: "ChatGPT" },
  { domain: "chat.openai.com", name: "ChatGPT" },
  { domain: "perplexity.ai", name: "Perplexity" },
  { domain: "claude.ai", name: "Claude" },
  { domain: "gemini.google.com", name: "Gemini" },
  { domain: "copilot.microsoft.com", name: "Copilot" },
  { domain: "grok.com", name: "Grok" },
  { domain: "x.ai", name: "Grok" },
  { domain: "you.com", name: "You.com" },
  { domain: "poe.com", name: "Poe" },
  { domain: "meta.ai", name: "Meta AI" },
];

export interface AiBotKeyItem {
  id: string;
  label: string;
  keyPrefix: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface AiBotCreatedKey extends AiBotKeyItem {
  apiKey: string;
}

export interface AiBotDailyPoint {
  day: string;
  searchFetch: number;
  training: number;
  referral: number;
  errors: number;
  total: number;
}

export interface AiBotBreakdownRow {
  botName: string;
  botCategory: AiBotCategory;
  hits: number;
  errorHits: number;
  uniquePaths: number;
}

export interface AiBotPathRow {
  path: string;
  hits: number;
  errorHits: number;
  bots: string[];
  statusClasses: Partial<Record<AiBotStatusClass, number>>;
}

export interface AiBotRecentEvent {
  id: string;
  botName: string;
  botCategory: AiBotCategory;
  path: string;
  statusCode: number;
  referrer: string | null;
  userAgent: string | null;
  occurredAt: string;
}

export interface AiBotCrawledVsCitedRow {
  path: string;
  crawlerHits: number;
  citationCount: number;
  bots: string[];
  status: AiCrawledVsCitedStatus;
}

export interface AiBotAnalyticsResponse {
  days: 7 | 30 | 90;
  startDay: string;
  endDay: string;
  ingestUrl: string;
  runId: string | null;
  projectDomain: string | null;
  summary: {
    totalBotHits: number;
    searchFetchHits: number;
    trainingHits: number;
    referralHits: number;
    errorHits: number;
    errorRate: number | null;
    uniquePaths: number;
  };
  daily: AiBotDailyPoint[];
  byBot: AiBotBreakdownRow[];
  topPaths: AiBotPathRow[];
  errorPaths: AiBotPathRow[];
  recentEvents: AiBotRecentEvent[];
  crawledVsCited: AiBotCrawledVsCitedRow[];
}

export interface AiReadinessBotRule {
  botName: string;
  category: Exclude<AiBotCategory, "referral">;
  operator: string;
  status: AiBotRuleStatus;
  matchedAgent: string | null;
}

export interface AiReadinessFileStatus {
  url: string;
  exists: boolean;
  statusCode: number | null;
  sizeBytes: number | null;
  preview: string | null;
  note: string | null;
}

export interface AiReadinessAudit {
  checkedAt: string;
  domain: string;
  origin: string;
  robotsTxt: AiReadinessFileStatus;
  llmsTxt: AiReadinessFileStatus;
  llmsFullTxt: AiReadinessFileStatus;
  botRules: AiReadinessBotRule[];
}
