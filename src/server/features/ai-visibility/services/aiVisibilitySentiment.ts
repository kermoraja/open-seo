import { z } from "zod";
import { getOpenRouterProvider } from "@/server/lib/openrouter";
import {
  getOptionalEnvValue,
  isEveryAppServerAuthMode,
} from "@/server/lib/runtime-env";
import type {
  AiSentiment,
  AiSentimentBackfillResult,
} from "@/shared/ai-visibility";
import type { AnalyzeAiSentimentInput } from "@/types/schemas/ai-visibility";
import { markdownToText } from "../providers/aiEvidence";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  countUnanalyzedSentimentObservations,
  listUnanalyzedSentimentObservations,
  updateMatchSentiments,
} from "../repositories/aiVisibilitySentimentRepository";
import { AiVisibilityError } from "./aiVisibilityErrors";

const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_SENTIMENT_MODEL = "google/gemini-2.5-flash-lite";
const MAX_ANSWER_CHARS = 6_000;
const CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 30_000;
const WORKFLOW_SENTIMENT_LIMIT = 40;

export interface SentimentConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ParsedSentimentItem {
  domain: string;
  sentiment: AiSentiment;
  score: number;
  summary: string | null;
}

function normalizeDomain(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
}

function clampScore(value: number) {
  return Math.max(-100, Math.min(100, Math.round(value)));
}

const rawItemSchema = z.object({
  domain: z.string().min(1),
  sentiment: z.string().min(1),
  score: z.coerce.number().optional(),
  summary: z.string().nullish(),
});

const rawWrapperSchema = z.union([
  z.array(rawItemSchema),
  z.object({ results: z.array(rawItemSchema) }),
  z.object({ brands: z.array(rawItemSchema) }),
]);

const chatCompletionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z
          .object({
            content: z.string().nullish(),
          })
          .optional(),
      }),
    )
    .optional(),
});

function normalizeSentimentLabel(value: string): AiSentiment | null {
  const lower = value.trim().toLowerCase();
  if (lower === "positive" || lower === "neutral" || lower === "negative") {
    return lower;
  }
  return null;
}

function defaultScoreFor(sentiment: AiSentiment) {
  if (sentiment === "positive") return 60;
  if (sentiment === "negative") return -60;
  return 0;
}

function stripJsonFence(raw: string) {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) return fenced[1].trim();
  const objectStart = trimmed.indexOf("{");
  const arrayStart = trimmed.indexOf("[");
  if (arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart)) {
    const end = trimmed.lastIndexOf("]");
    if (end > arrayStart) return trimmed.slice(arrayStart, end + 1);
  }
  if (objectStart >= 0) {
    const end = trimmed.lastIndexOf("}");
    if (end > objectStart) return trimmed.slice(objectStart, end + 1);
  }
  return trimmed;
}

/**
 * Parses sentiment JSON returned by any OpenAI-compatible Instruct model
 * (Hetzner, vLLM, Ollama, OpenRouter). Unknown/hallucinated domains are dropped.
 */
export function parseSentimentResponse(
  rawText: string,
  expectedDomains: string[],
): ParsedSentimentItem[] {
  const allowed = new Set(expectedDomains.map(normalizeDomain));
  if (!allowed.size) return [];
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFence(rawText));
  } catch {
    return [];
  }
  const validated = rawWrapperSchema.safeParse(parsedJson);
  if (!validated.success) return [];
  const items = Array.isArray(validated.data)
    ? validated.data
    : "results" in validated.data
      ? validated.data.results
      : validated.data.brands;

  const seen = new Set<string>();
  const out: ParsedSentimentItem[] = [];
  for (const item of items) {
    const domain = normalizeDomain(item.domain);
    if (!allowed.has(domain) || seen.has(domain)) continue;
    const sentiment = normalizeSentimentLabel(item.sentiment);
    if (!sentiment) continue;
    const score =
      item.score !== undefined && Number.isFinite(item.score)
        ? clampScore(item.score)
        : defaultScoreFor(sentiment);
    const summary = item.summary?.trim()
      ? item.summary.trim().slice(0, 200)
      : null;
    seen.add(domain);
    out.push({ domain, sentiment, score, summary });
  }
  return out;
}

async function resolveSentimentConfig(): Promise<SentimentConfig | null> {
  const [
    sentimentBaseUrl,
    sentimentApiKey,
    sentimentModel,
    openrouterBaseUrl,
    openrouterApiKey,
    openrouterModel,
  ] = await Promise.all([
    getOptionalEnvValue("AI_SENTIMENT_BASE_URL"),
    getOptionalEnvValue("AI_SENTIMENT_API_KEY"),
    getOptionalEnvValue("AI_SENTIMENT_MODEL"),
    getOptionalEnvValue("OPENROUTER_BASE_URL"),
    getOptionalEnvValue("OPENROUTER_API_KEY"),
    getOptionalEnvValue("OPENROUTER_MODEL"),
  ]);

  if (sentimentBaseUrl) {
    const model = sentimentModel ?? openrouterModel;
    if (!model) return null;
    return {
      baseUrl: sentimentBaseUrl,
      apiKey: sentimentApiKey ?? openrouterApiKey ?? "",
      model,
    };
  }

  const apiKey = sentimentApiKey ?? openrouterApiKey;
  if (apiKey) {
    return {
      baseUrl: openrouterBaseUrl ?? DEFAULT_OPENROUTER_BASE_URL,
      apiKey,
      model: sentimentModel ?? openrouterModel ?? DEFAULT_SENTIMENT_MODEL,
    };
  }

  return null;
}

export async function isSentimentConfigured(): Promise<boolean> {
  if (await resolveSentimentConfig()) return true;
  if (await isEveryAppServerAuthMode()) {
    return Boolean(await getOpenRouterProvider());
  }
  return false;
}

function buildMessages(
  answerText: string,
  brands: { name: string; domain: string }[],
) {
  const brandList = brands
    .map((b) => `- ${b.name} (domain: ${normalizeDomain(b.domain)})`)
    .join("\n");
  return [
    {
      role: "system",
      content:
        'You analyze how an AI answer portrays each listed brand. Reply ONLY with a JSON object of the form {"results":[{"domain":"example.com","sentiment":"positive|neutral|negative","score":-100..100,"summary":"one short sentence"}]}. Base your judgment only on the answer text. Do not invent domains.',
    },
    {
      role: "user",
      content: `Brands to evaluate:\n${brandList}\n\nAI answer text:\n${answerText.slice(0, MAX_ANSWER_CHARS)}`,
    },
  ];
}

async function classifyObservationSentiment(
  config: SentimentConfig,
  answerMarkdown: string,
  brands: { name: string; domain: string }[],
): Promise<ParsedSentimentItem[]> {
  const answerText = markdownToText(answerMarkdown);
  if (!answerText.trim()) return [];
  const url = `${config.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      max_tokens: 512,
      messages: buildMessages(answerText, brands),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Sentiment model returned HTTP ${response.status}`);
  }
  const body = chatCompletionSchema.safeParse(await response.json());
  const content = body.success
    ? (body.data.choices?.[0]?.message?.content ?? "")
    : "";
  return parseSentimentResponse(
    content,
    brands.map((b) => b.domain),
  );
}

async function processRunSentiment(
  config: SentimentConfig,
  runId: string,
  limit: number,
): Promise<AiSentimentBackfillResult> {
  const items = await listUnanalyzedSentimentObservations(runId, limit);
  let analyzed = 0;
  let skipped = 0;
  let failed = 0;
  const now = new Date().toISOString();
  const updates: Parameters<typeof updateMatchSentiments>[0] = [];

  for (let i = 0; i < items.length; i += CONCURRENCY) {
    const chunk = items.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      chunk.map((item) =>
        classifyObservationSentiment(config, item.answerMarkdown, item.matches),
      ),
    );
    for (const [idx, result] of settled.entries()) {
      const item = chunk[idx];
      if (result.status === "rejected") {
        failed++;
        continue;
      }
      const byDomain = new Map(result.value.map((r) => [r.domain, r]));
      let matchedAny = false;
      for (const match of item.matches) {
        const parsed = byDomain.get(normalizeDomain(match.domain));
        if (!parsed) continue;
        matchedAny = true;
        updates.push({
          id: match.id,
          sentiment: parsed.sentiment,
          sentimentScore: parsed.score,
          sentimentSummary: parsed.summary,
          sentimentAnalyzedAt: now,
        });
      }
      if (matchedAny) analyzed++;
      else skipped++;
    }
  }

  if (updates.length) {
    await updateMatchSentiments(updates);
  }
  const remaining = await countUnanalyzedSentimentObservations(runId);
  return { runId, analyzed, skipped, failed, remaining };
}

export async function analyzeRunSentiment(
  input: AnalyzeAiSentimentInput,
): Promise<AiSentimentBackfillResult> {
  const config = await resolveSentimentConfig();
  if (!config) {
    throw new AiVisibilityError(
      "SENTIMENT_NOT_CONFIGURED",
      "Configure AI_SENTIMENT_* or OPENROUTER_API_KEY to run sentiment analysis.",
    );
  }
  const run = input.runId
    ? await repo.getRun(input.projectId, input.runId)
    : ((await repo.listRuns(input.projectId, 1))[0] ?? null);
  if (!run) {
    throw new AiVisibilityError(
      "RUN_NOT_FOUND",
      "This run is not available in the selected project.",
    );
  }
  return processRunSentiment(config, run.id, input.limit);
}

/**
 * Best-effort post-run hook used in AiVisibilityWorkflow. Never throws so a
 * sentiment provider hiccup cannot fail an otherwise completed tracking run.
 */
export async function analyzeRunSentimentBestEffort(
  runId: string,
  limit = WORKFLOW_SENTIMENT_LIMIT,
) {
  const config = await resolveSentimentConfig();
  if (!config) return;
  try {
    await processRunSentiment(config, runId, limit);
  } catch (error) {
    console.warn(`[ai-visibility] ${runId} sentiment failed:`, error);
  }
}
