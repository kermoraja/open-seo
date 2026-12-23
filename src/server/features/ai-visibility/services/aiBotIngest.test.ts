import { beforeEach, describe, expect, it, vi } from "vitest";
import type { runBatch as RunBatchFn } from "@/db/runBatch";
import { createAiVisibilityTestDb } from "../aiVisibilityTestDb";

const testDb = vi.hoisted(() => ({
  current: null as Awaited<ReturnType<typeof createAiVisibilityTestDb>> | null,
}));

vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1" },
}));

vi.mock("@/db", () => ({
  get db() {
    if (!testDb.current) throw new Error("testDb not initialized");
    return testDb.current.db;
  },
}));

vi.mock("@/db/runBatch", () => ({
  runBatch: (fn: Parameters<typeof RunBatchFn>[0]) => {
    if (!testDb.current) throw new Error("testDb not initialized");
    return testDb.current.runBatch(fn);
  },
}));

import { aiBotRecentEvents } from "@/db/schema";
import { pruneOldBotEvents } from "../repositories/aiBotRepository";
import {
  createProjectBotKey,
  getBotAnalytics,
  revokeProjectBotKey,
} from "./aiBotAnalytics";
import { handleAiBotIngestRequest } from "./aiBotIngest";

function ingestRequest(body: unknown, apiKey?: string, rawBody?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) headers["X-Bot-Key"] = apiKey;
  return new Request("https://seo.example.com/api/v1/ai-bots/ingest", {
    method: "POST",
    headers,
    body: rawBody ?? JSON.stringify(body),
  });
}

describe("aiBotIngest and analytics", () => {
  beforeEach(async () => {
    if (!testDb.current) {
      testDb.current = await createAiVisibilityTestDb();
    }
    await testDb.current.seedProject();
  });

  it("rejects missing, invalid, and revoked API keys", async () => {
    const missing = await handleAiBotIngestRequest(
      ingestRequest({ path: "/", userAgent: "GPTBot/1.0" }),
    );
    expect(missing.status).toBe(401);

    const created = await createProjectBotKey({
      projectId: "project",
      label: "Worker",
    });
    const invalid = await handleAiBotIngestRequest(
      ingestRequest({ path: "/", userAgent: "GPTBot/1.0" }, "oseo_bot_wrong"),
    );
    expect(invalid.status).toBe(401);

    await revokeProjectBotKey({ projectId: "project", keyId: created.id });
    const revoked = await handleAiBotIngestRequest(
      ingestRequest({ path: "/", userAgent: "GPTBot/1.0" }, created.apiKey),
    );
    expect(revoked.status).toBe(401);
  });

  it("enforces payload size limit and schema validation", async () => {
    const created = await createProjectBotKey({
      projectId: "project",
      label: "Worker",
    });

    const oversized = await handleAiBotIngestRequest(
      ingestRequest({}, created.apiKey, "x".repeat(65 * 1024)),
    );
    expect(oversized.status).toBe(413);

    const badPayload = await handleAiBotIngestRequest(
      ingestRequest({ events: [] }, created.apiKey),
    );
    expect(badPayload.status).toBe(400);
  });

  it("aggregates bot hits, errors, referrals, and builds Crawled vs Cited", async () => {
    const created = await createProjectBotKey({
      projectId: "project",
      label: "Worker",
    });
    const nowIso = new Date().toISOString();

    const first = await handleAiBotIngestRequest(
      ingestRequest(
        {
          events: [
            {
              path: "/blog/guide/",
              status: 200,
              userAgent: "OAI-SearchBot/1.0",
              timestamp: nowIso,
            },
            {
              path: "/missing-page",
              status: 404,
              userAgent: "GPTBot/1.0",
              timestamp: nowIso,
            },
            {
              path: "/pricing",
              status: 200,
              userAgent: "Mozilla/5.0 Chrome/130.0",
              referrer: "https://chatgpt.com/",
              timestamp: nowIso,
            },
            {
              path: "/ignored",
              status: 200,
              userAgent: "Googlebot/2.1",
              timestamp: nowIso,
            },
          ],
        },
        created.apiKey,
      ),
    );
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ accepted: 3, ignored: 1 });

    // Send another hit to the same path/bot/status to verify atomic increment.
    const second = await handleAiBotIngestRequest(
      ingestRequest(
        {
          path: "/blog/guide",
          status: 200,
          userAgent: "OAI-SearchBot/1.0",
          timestamp: nowIso,
        },
        created.apiKey,
      ),
    );
    expect(second.status).toBe(202);

    // Seed a run with own-domain citations for /blog/guide and /cited-only.
    await testDb.current!.client.executeMultiple(`
      INSERT INTO ai_trackers (id, project_id, created_at)
        VALUES ('tracker', 'project', '${nowIso}');
      INSERT INTO ai_prompts (id, tracker_id, topic, text, created_at)
        VALUES ('prompt', 'tracker', 'SEO', 'best seo tool', '${nowIso}');
      INSERT INTO ai_runs (id, tracker_id, project_id, trigger, status, location_code, language_code, created_at)
        VALUES ('run-1', 'tracker', 'project', 'manual', 'completed', 2840, 'en', '${nowIso}');
      INSERT INTO ai_observations (id, run_id, prompt_id, engine, branded, status, answer_markdown)
        VALUES ('obs-1', 'run-1', 'prompt', 'chatgpt', 0, 'completed', 'Try OpenSEO.');
      INSERT INTO ai_sources (id, observation_id, url, domain, position)
        VALUES ('src-1', 'obs-1', 'https://openseo.so/blog/guide?utm=ai', 'openseo.so', 1);
      INSERT INTO ai_sources (id, observation_id, url, domain, position)
        VALUES ('src-2', 'obs-1', 'https://openseo.so/cited-only', 'openseo.so', 2);
      INSERT INTO ai_sources (id, observation_id, url, domain, position)
        VALUES ('src-3', 'obs-1', 'https://other.example/post', 'other.example', 3);
    `);

    const analytics = await getBotAnalytics(
      { projectId: "project", days: 7, runId: "run-1" },
      "https://seo.example.com",
    );

    expect(analytics.summary.totalBotHits).toBe(3);
    expect(analytics.summary.searchFetchHits).toBe(2);
    expect(analytics.summary.trainingHits).toBe(1);
    expect(analytics.summary.referralHits).toBe(1);
    expect(analytics.summary.errorHits).toBe(1);
    expect(analytics.errorPaths[0]?.path).toBe("/missing-page");

    const byPath = new Map(analytics.crawledVsCited.map((r) => [r.path, r]));
    expect(byPath.get("/blog/guide")?.status).toBe("crawled_and_cited");
    expect(byPath.get("/blog/guide")?.crawlerHits).toBe(2);
    expect(byPath.get("/missing-page")?.status).toBe("crawled_not_cited");
    expect(byPath.get("/cited-only")?.status).toBe("cited_not_crawled");
    expect(byPath.has("/post")).toBe(false);
  });

  it("prunes recent bot events older than 14 days", async () => {
    const now = new Date("2026-12-23T12:00:00.000Z");
    const oldIso = new Date("2026-12-01T12:00:00.000Z").toISOString();
    const freshIso = new Date("2026-12-20T12:00:00.000Z").toISOString();

    await testDb.current!.db.insert(aiBotRecentEvents).values([
      {
        id: "old",
        projectId: "project",
        botName: "GPTBot",
        botCategory: "training",
        path: "/old",
        statusCode: 200,
        occurredAt: oldIso,
      },
      {
        id: "fresh",
        projectId: "project",
        botName: "GPTBot",
        botCategory: "training",
        path: "/fresh",
        statusCode: 200,
        occurredAt: freshIso,
      },
    ]);

    await pruneOldBotEvents(now, "project");
    const rows = await testDb.current!.db.select().from(aiBotRecentEvents);
    expect(rows.map((r) => r.id)).toEqual(["fresh"]);
  });
});
