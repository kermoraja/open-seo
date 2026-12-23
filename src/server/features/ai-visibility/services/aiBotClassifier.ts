import {
  AI_REFERRAL_DOMAINS,
  type AiBotCategory,
  type AiBotStatusClass,
} from "@/shared/ai-bots";

export interface AiBotClassification {
  botName: string;
  botCategory: AiBotCategory;
}

interface BotPattern {
  pattern: RegExp;
  name: string;
  category: Exclude<AiBotCategory, "referral">;
}

// Ordered most-specific first so e.g. OAI-SearchBot / ChatGPT-User /
// Perplexity-User / Claude-User match before broader family tokens.
// Plain Googlebot and Bingbot are intentionally omitted.
const BOT_PATTERNS: readonly BotPattern[] = [
  { pattern: /\boai-searchbot\b/i, name: "OAI-SearchBot", category: "search" },
  {
    pattern: /\bchatgpt-user\b/i,
    name: "ChatGPT-User",
    category: "user_fetch",
  },
  { pattern: /\bgptbot\b/i, name: "GPTBot", category: "training" },
  { pattern: /\bclaude-user\b/i, name: "Claude-User", category: "user_fetch" },
  { pattern: /\bclaude-web\b/i, name: "Claude-Web", category: "user_fetch" },
  { pattern: /\bclaudebot\b/i, name: "ClaudeBot", category: "training" },
  { pattern: /\banthropic-ai\b/i, name: "anthropic-ai", category: "training" },
  {
    pattern: /\bperplexity-user\b/i,
    name: "Perplexity-User",
    category: "user_fetch",
  },
  { pattern: /\bperplexitybot\b/i, name: "PerplexityBot", category: "search" },
  {
    pattern: /\bgoogle-extended\b/i,
    name: "Google-Extended",
    category: "training",
  },
  {
    pattern: /\bapplebot-extended\b/i,
    name: "Applebot-Extended",
    category: "training",
  },
  { pattern: /\bbytespider\b/i, name: "Bytespider", category: "training" },
  { pattern: /\bccbot\b/i, name: "CCBot", category: "training" },
  {
    pattern: /\bmeta-externalagent\b/i,
    name: "Meta-ExternalAgent",
    category: "training",
  },
  {
    pattern: /\bmeta-externalfetcher\b/i,
    name: "Meta-ExternalFetcher",
    category: "user_fetch",
  },
  { pattern: /\bgrok(?:bot)?\b/i, name: "Grok", category: "search" },
  { pattern: /\bamazonbot\b/i, name: "Amazonbot", category: "search" },
  { pattern: /\bcohere-ai\b/i, name: "cohere-ai", category: "training" },
  { pattern: /\bdiffbot\b/i, name: "Diffbot", category: "training" },
  { pattern: /\byoubot\b/i, name: "YouBot", category: "search" },
  { pattern: /\bduckassistbot\b/i, name: "DuckAssistBot", category: "search" },
  {
    pattern: /\bmistralai-user\b/i,
    name: "MistralAI-User",
    category: "user_fetch",
  },
];

export function classifyAiBotUserAgent(
  userAgent: string | null | undefined,
): AiBotClassification | null {
  if (!userAgent) return null;
  for (const entry of BOT_PATTERNS) {
    if (entry.pattern.test(userAgent)) {
      return { botName: entry.name, botCategory: entry.category };
    }
  }
  return null;
}

export function classifyAiReferrer(
  referrer: string | null | undefined,
): AiBotClassification | null {
  if (!referrer) return null;
  let host: string;
  try {
    host = new URL(referrer.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!host) return null;
  for (const entry of AI_REFERRAL_DOMAINS) {
    if (host === entry.domain || host.endsWith(`.${entry.domain}`)) {
      return { botName: entry.name, botCategory: "referral" };
    }
  }
  return null;
}

export function classifyAiTraffic(input: {
  userAgent?: string | null;
  referrer?: string | null;
}): AiBotClassification | null {
  return (
    classifyAiBotUserAgent(input.userAgent) ??
    classifyAiReferrer(input.referrer)
  );
}

/**
 * Normalizes a request path or full URL into a canonical pathname:
 * strips origin, query string, and hash; ensures leading "/";
 * collapses duplicate slashes; strips trailing "/" except root; caps at 500 chars.
 */
export function normalizeBotPath(rawPath: string): string {
  let pathname = rawPath.trim();
  if (/^https?:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      pathname = pathname.replace(/^https?:\/\/[^/?#]*/i, "");
    }
  }
  const queryIndex = pathname.indexOf("?");
  if (queryIndex !== -1) pathname = pathname.slice(0, queryIndex);
  const hashIndex = pathname.indexOf("#");
  if (hashIndex !== -1) pathname = pathname.slice(0, hashIndex);
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  pathname = pathname.replace(/\/{2,}/g, "/");
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }
  return pathname.slice(0, 500) || "/";
}

export function toStatusClass(statusCode: number): AiBotStatusClass {
  if (statusCode >= 500) return "5xx";
  if (statusCode >= 400) return "4xx";
  if (statusCode >= 300) return "3xx";
  return "2xx";
}

const MAX_PAST_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;

export function normalizeEventTimestamp(
  raw?: string | null,
  now: Date = new Date(),
): { day: string; occurredAt: string } {
  const nowMs = now.getTime();
  let date = now;
  if (raw) {
    const parsed = new Date(raw);
    const ms = parsed.getTime();
    if (
      !Number.isNaN(ms) &&
      ms >= nowMs - MAX_PAST_MS &&
      ms <= nowMs + MAX_FUTURE_MS
    ) {
      date = parsed;
    }
  }
  const iso = date.toISOString();
  return { day: iso.slice(0, 10), occurredAt: iso };
}
