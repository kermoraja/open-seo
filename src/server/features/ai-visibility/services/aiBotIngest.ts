import { aiBotIngestPayloadSchema } from "@/types/schemas/ai-bots";
import {
  findActiveKeyByHash,
  hashBotKey,
  pruneOldBotEvents,
  recordBotIngestBatch,
  type DailyStatUpsert,
  type RecentEventInsert,
} from "../repositories/aiBotRepository";
import {
  classifyAiTraffic,
  normalizeBotPath,
  normalizeEventTimestamp,
  toStatusClass,
} from "./aiBotClassifier";

const MAX_BODY_BYTES = 64 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 120;
const RATE_MAX_KEYS = 2_000;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Bot-Key",
  "Access-Control-Max-Age": "86400",
};

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

function jsonWithCors(body: unknown, status: number, extra?: HeadersInit) {
  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", "application/json");
  if (extra) {
    new Headers(extra).forEach((value, key) => headers.set(key, value));
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function allowRateLimit(keyHash: string, nowMs: number): boolean {
  const existing = rateBuckets.get(keyHash);
  if (existing && existing.resetAt > nowMs) {
    if (existing.count >= RATE_MAX_REQUESTS) return false;
    existing.count += 1;
    return true;
  }
  if (rateBuckets.size >= RATE_MAX_KEYS) {
    for (const [k, bucket] of rateBuckets) {
      if (bucket.resetAt <= nowMs) rateBuckets.delete(k);
    }
    if (rateBuckets.size >= RATE_MAX_KEYS) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest !== undefined) rateBuckets.delete(oldest);
    }
  }
  rateBuckets.set(keyHash, { count: 1, resetAt: nowMs + RATE_WINDOW_MS });
  return true;
}

async function readBoundedJsonBody(
  request: Request,
): Promise<{ ok: true; text: string } | { ok: false; status: 413 | 400 }> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { ok: false, status: 413 };
  }
  const stream = request.body as ReadableStream<Uint8Array> | null;
  if (!stream) return { ok: false, status: 400 };
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false, status: 413 };
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return { ok: true, text };
}

export async function handleAiBotIngestRequest(
  request: Request,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== "POST") {
    return jsonWithCors({ error: "Method not allowed" }, 405);
  }

  const rawKey = request.headers.get("x-bot-key")?.trim();
  if (!rawKey || rawKey.length > 128) {
    return jsonWithCors({ error: "Missing or invalid X-Bot-Key" }, 401);
  }

  const keyHash = await hashBotKey(rawKey);
  const activeKey = await findActiveKeyByHash(keyHash);
  if (!activeKey) {
    return jsonWithCors({ error: "Invalid or revoked API key" }, 401);
  }

  if (!allowRateLimit(keyHash, Date.now())) {
    return jsonWithCors({ error: "Rate limit exceeded" }, 429, {
      "Retry-After": "60",
    });
  }

  const bodyResult = await readBoundedJsonBody(request);
  if (!bodyResult.ok) {
    return jsonWithCors(
      {
        error:
          bodyResult.status === 413
            ? "Payload exceeds 64 KB limit"
            : "Empty request body",
      },
      bodyResult.status,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return jsonWithCors({ error: "Invalid JSON payload" }, 400);
  }

  const validated = aiBotIngestPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    return jsonWithCors({ error: "Invalid event payload" }, 400);
  }

  const now = new Date();
  const dailyMap = new Map<string, DailyStatUpsert>();
  const recentRows: RecentEventInsert[] = [];
  let ignored = 0;

  for (const event of validated.data) {
    const userAgent = (event.userAgent ?? event.user_agent ?? "").trim();
    const referrer = (event.referrer ?? event.referer ?? "").trim();
    const classification = classifyAiTraffic({ userAgent, referrer });
    if (!classification) {
      ignored += 1;
      continue;
    }

    const path = normalizeBotPath(event.path);
    const statusCode = event.status;
    const statusClass = toStatusClass(statusCode);
    const { day, occurredAt } = normalizeEventTimestamp(
      event.occurredAt ?? event.timestamp,
      now,
    );

    const key = `${day}\0${classification.botName}\0${path}\0${statusClass}`;
    const existing = dailyMap.get(key);
    if (existing) {
      existing.hits = (existing.hits ?? 0) + 1;
    } else {
      dailyMap.set(key, {
        id: crypto.randomUUID(),
        day,
        botName: classification.botName,
        botCategory: classification.botCategory,
        path,
        statusClass,
        hits: 1,
      });
    }

    recentRows.push({
      id: crypto.randomUUID(),
      botName: classification.botName,
      botCategory: classification.botCategory,
      path,
      statusCode,
      referrer: referrer ? referrer.slice(0, 500) : null,
      userAgent: userAgent ? userAgent.slice(0, 300) : null,
      occurredAt,
    });
  }

  if (recentRows.length > 0) {
    await recordBotIngestBatch(
      activeKey.projectId,
      [...dailyMap.values()],
      recentRows,
    );
    if (Math.random() < 0.05) {
      await pruneOldBotEvents(now, activeKey.projectId).catch(() => undefined);
    }
  }

  return jsonWithCors({ accepted: recentRows.length, ignored }, 202);
}
