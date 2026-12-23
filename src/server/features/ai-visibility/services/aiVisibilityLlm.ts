import { z } from "zod";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_LLM_MODEL = "google/gemini-2.5-flash-lite";

export interface AiVisibilityLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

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

export function stripJsonFence(raw: string): string {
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
 * Resolves any OpenAI-compatible chat completions endpoint. Prefers
 * AI_SENTIMENT_* env vars (e.g. Hetzner Inference) and falls back to OPENROUTER_*.
 */
export async function resolveAiVisibilityLlmConfig(): Promise<AiVisibilityLlmConfig | null> {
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
      model: sentimentModel ?? openrouterModel ?? DEFAULT_LLM_MODEL,
    };
  }

  return null;
}

/**
 * Calls an OpenAI-compatible /chat/completions endpoint without strict
 * response_format/json_schema so providers like Hetzner GLM, vLLM, and Ollama
 * work reliably alongside OpenRouter.
 */
export async function callAiVisibilityLlm({
  config,
  system,
  user,
  maxTokens = 512,
  temperature = 0,
  timeoutMs = 30_000,
}: {
  config: AiVisibilityLlmConfig;
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<string> {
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
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`AI visibility model returned HTTP ${response.status}`);
  }
  const body = chatCompletionSchema.safeParse(await response.json());
  return body.success ? (body.data.choices?.[0]?.message?.content ?? "") : "";
}
