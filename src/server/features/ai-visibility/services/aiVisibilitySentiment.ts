import { z } from "zod";
import { getOpenRouterProvider } from "@/server/lib/openrouter";
import { isEveryAppServerAuthMode } from "@/server/lib/runtime-env";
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
import {
  callAiVisibilityLlm,
  resolveAiVisibilityLlmConfig,
  stripJsonFence,
  type AiVisibilityLlmConfig,
} from "./aiVisibilityLlm";

const MAX_ANSWER_CHARS = 6_000;
const CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 30_000;
const WORKFLOW_SENTIMENT_LIMIT = 40;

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

export async function isSentimentConfigured(): Promise<boolean> {
  if (await resolveAiVisibilityLlmConfig()) return true;
  if (await isEveryAppServerAuthMode()) {
    return Boolean(await getOpenRouterProvider());
  }
  return false;
}

async function classifyObservationSentiment(
  config: AiVisibilityLlmConfig,
  answerMarkdown: string,
  brands: { name: string; domain: string }[],
): Promise<ParsedSentimentItem[]> {
  const answerText = markdownToText(answerMarkdown);
  if (!answerText.trim()) return [];
  const brandList = brands
    .map((b) => `- ${b.name} (domain: ${normalizeDomain(b.domain)})`)
    .join("\n");
  const content = await callAiVisibilityLlm({
    config,
    system:
      'You analyze how an AI answer portrays each listed brand. Reply ONLY with a JSON object of the form {"results":[{"domain":"example.com","sentiment":"positive|neutral|negative","score":-100..100,"summary":"one short sentence"}]}. Base your judgment only on the answer text. Do not invent domains.',
    user: `Brands to evaluate:\n${brandList}\n\nAI answer text:\n${answerText.slice(0, MAX_ANSWER_CHARS)}`,
    maxTokens: 1536,
    reasoningEffort: "low",
    temperature: 0,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  return parseSentimentResponse(
    content,
    brands.map((b) => b.domain),
  );
}

async function processRunSentiment(
  config: AiVisibilityLlmConfig,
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
  const config = await resolveAiVisibilityLlmConfig();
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
  const config = await resolveAiVisibilityLlmConfig();
  if (!config) return;
  try {
    await processRunSentiment(config, runId, limit);
  } catch (error) {
    console.warn(`[ai-visibility] ${runId} sentiment failed:`, error);
  }
}
