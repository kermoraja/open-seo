import { sort } from "remeda";
import type {
  AiBotAnalyticsResponse,
  AiBotBreakdownRow,
  AiBotCategory,
  AiBotCrawledVsCitedRow,
  AiBotCreatedKey,
  AiBotDailyPoint,
  AiBotKeyItem,
  AiBotPathRow,
  AiBotStatusClass,
} from "@/shared/ai-bots";
import type {
  CreateAiBotKeyInput,
  GetAiBotAnalyticsInput,
  RevokeAiBotKeyInput,
} from "@/types/schemas/ai-bots";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  generateRawBotKey,
  hashBotKey,
  insertBotKey,
  listBotKeys,
  listDailyStatsSince,
  listRecentEvents,
  revokeBotKey,
} from "../repositories/aiBotRepository";
import { normalizeBotPath } from "./aiBotClassifier";
import { ownedAiDomain } from "./aiVisibilityMatching";

const INGEST_PATH = "/api/v1/ai-bots/ingest";

function utcDayOffset(now: Date, daysAgo: number): string {
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function buildDaySeries(
  days: number,
  now: Date,
  rows: {
    day: string;
    botCategory: AiBotCategory;
    statusClass: AiBotStatusClass;
    hits: number;
  }[],
): AiBotDailyPoint[] {
  const map = new Map<string, AiBotDailyPoint>();
  for (let offset = days - 1; offset >= 0; offset--) {
    const day = utcDayOffset(now, offset);
    map.set(day, {
      day,
      searchFetch: 0,
      training: 0,
      referral: 0,
      errors: 0,
      total: 0,
    });
  }
  for (const row of rows) {
    const point = map.get(row.day);
    if (!point) continue;
    point.total += row.hits;
    if (row.botCategory === "referral") {
      point.referral += row.hits;
    } else if (row.botCategory === "training") {
      point.training += row.hits;
    } else {
      point.searchFetch += row.hits;
    }
    if (
      row.botCategory !== "referral" &&
      (row.statusClass === "4xx" || row.statusClass === "5xx")
    ) {
      point.errors += row.hits;
    }
  }
  return [...map.values()];
}

function isErrorStatus(statusClass: AiBotStatusClass): boolean {
  return statusClass === "4xx" || statusClass === "5xx";
}

async function buildCrawledVsCited(input: {
  projectDomain: string | null;
  runId: string | null;
  crawlerPathMap: Map<
    string,
    { path: string; hits: number; bots: Set<string> }
  >;
}): Promise<AiBotCrawledVsCitedRow[]> {
  const citedMap = new Map<string, { path: string; count: number }>();

  if (input.runId && input.projectDomain) {
    const observations = await repo.getObservations([input.runId]);
    const evidence = await repo.getEvidence(observations.map((o) => o.id));
    for (const source of evidence.sources) {
      if (!ownedAiDomain(source.domain, input.projectDomain)) continue;
      const path = normalizeBotPath(source.url);
      const key = path.toLowerCase();
      const entry = citedMap.get(key) ?? { path, count: 0 };
      entry.count += 1;
      citedMap.set(key, entry);
    }
  }

  const allKeys = new Set([...input.crawlerPathMap.keys(), ...citedMap.keys()]);
  const combined: AiBotCrawledVsCitedRow[] = [];
  for (const key of allKeys) {
    const crawl = input.crawlerPathMap.get(key);
    const cited = citedMap.get(key);
    const crawlerHits = crawl?.hits ?? 0;
    const citationCount = cited?.count ?? 0;
    const status: AiBotCrawledVsCitedRow["status"] =
      crawlerHits > 0 && citationCount > 0
        ? "crawled_and_cited"
        : crawlerHits > 0
          ? "crawled_not_cited"
          : "cited_not_crawled";
    combined.push({
      path: crawl?.path ?? cited?.path ?? "/",
      crawlerHits,
      citationCount,
      bots: crawl ? sort([...crawl.bots], (a, b) => a.localeCompare(b)) : [],
      status,
    });
  }

  return sort(
    combined,
    (a, b) =>
      b.crawlerHits - a.crawlerHits ||
      b.citationCount - a.citationCount ||
      a.path.localeCompare(b.path),
  ).slice(0, 50);
}

export async function getBotAnalytics(
  input: GetAiBotAnalyticsInput,
  publicOrigin: string,
): Promise<AiBotAnalyticsResponse> {
  const now = new Date();
  const startDay = utcDayOffset(now, input.days - 1);
  const endDay = utcDayOffset(now, 0);

  const [dailyStats, recentEvents, project, targetRun] = await Promise.all([
    listDailyStatsSince(input.projectId, startDay),
    listRecentEvents(input.projectId, 50),
    repo.getProject(input.projectId),
    input.runId
      ? repo.getRun(input.projectId, input.runId)
      : repo.listRuns(input.projectId, 1).then((runs) => runs[0] ?? null),
  ]);

  let totalBotHits = 0;
  let searchFetchHits = 0;
  let trainingHits = 0;
  let referralHits = 0;
  let errorHits = 0;

  const botMap = new Map<
    string,
    {
      botName: string;
      botCategory: AiBotCategory;
      hits: number;
      errorHits: number;
      paths: Set<string>;
    }
  >();
  const pathMap = new Map<
    string,
    {
      path: string;
      hits: number;
      errorHits: number;
      bots: Set<string>;
      statusClasses: Partial<Record<AiBotStatusClass, number>>;
    }
  >();
  const crawlerPathMap = new Map<
    string,
    { path: string; hits: number; bots: Set<string> }
  >();

  for (const row of dailyStats) {
    const err = isErrorStatus(row.statusClass);
    if (row.botCategory === "referral") {
      referralHits += row.hits;
    } else {
      totalBotHits += row.hits;
      if (row.botCategory === "training") trainingHits += row.hits;
      else searchFetchHits += row.hits;
      if (err) errorHits += row.hits;

      const crawlKey = row.path.toLowerCase();
      const crawlEntry = crawlerPathMap.get(crawlKey) ?? {
        path: row.path,
        hits: 0,
        bots: new Set<string>(),
      };
      crawlEntry.hits += row.hits;
      crawlEntry.bots.add(row.botName);
      crawlerPathMap.set(crawlKey, crawlEntry);
    }

    const botKey = `${row.botName}\0${row.botCategory}`;
    const botEntry = botMap.get(botKey) ?? {
      botName: row.botName,
      botCategory: row.botCategory,
      hits: 0,
      errorHits: 0,
      paths: new Set<string>(),
    };
    botEntry.hits += row.hits;
    if (err) botEntry.errorHits += row.hits;
    botEntry.paths.add(row.path);
    botMap.set(botKey, botEntry);

    if (row.botCategory !== "referral") {
      const pathEntry = pathMap.get(row.path) ?? {
        path: row.path,
        hits: 0,
        errorHits: 0,
        bots: new Set<string>(),
        statusClasses: {},
      };
      pathEntry.hits += row.hits;
      if (err) pathEntry.errorHits += row.hits;
      pathEntry.bots.add(row.botName);
      pathEntry.statusClasses[row.statusClass] =
        (pathEntry.statusClasses[row.statusClass] ?? 0) + row.hits;
      pathMap.set(row.path, pathEntry);
    }
  }

  const byBot: AiBotBreakdownRow[] = sort(
    [...botMap.values()].map((b) => ({
      botName: b.botName,
      botCategory: b.botCategory,
      hits: b.hits,
      errorHits: b.errorHits,
      uniquePaths: b.paths.size,
    })),
    (a, b) => b.hits - a.hits || a.botName.localeCompare(b.botName),
  );

  const allPaths: AiBotPathRow[] = [...pathMap.values()].map((p) => ({
    path: p.path,
    hits: p.hits,
    errorHits: p.errorHits,
    bots: sort([...p.bots], (a, b) => a.localeCompare(b)),
    statusClasses: p.statusClasses,
  }));

  const topPaths = sort(
    allPaths,
    (a, b) => b.hits - a.hits || a.path.localeCompare(b.path),
  ).slice(0, 30);

  const errorPaths = sort(
    allPaths.filter((p) => p.errorHits > 0),
    (a, b) => b.errorHits - a.errorHits || a.path.localeCompare(b.path),
  ).slice(0, 20);

  const crawledVsCited = await buildCrawledVsCited({
    projectDomain: project?.domain ?? null,
    runId: targetRun?.id ?? null,
    crawlerPathMap,
  });

  const ingestUrl = new URL(INGEST_PATH, publicOrigin).toString();

  return {
    days: input.days,
    startDay,
    endDay,
    ingestUrl,
    runId: targetRun?.id ?? null,
    projectDomain: project?.domain ?? null,
    summary: {
      totalBotHits,
      searchFetchHits,
      trainingHits,
      referralHits,
      errorHits,
      errorRate: totalBotHits > 0 ? (errorHits / totalBotHits) * 100 : null,
      uniquePaths: pathMap.size,
    },
    daily: buildDaySeries(input.days, now, dailyStats),
    byBot,
    topPaths,
    errorPaths,
    recentEvents: recentEvents.map((e) => ({
      id: e.id,
      botName: e.botName,
      botCategory: e.botCategory,
      path: e.path,
      statusCode: e.statusCode,
      referrer: e.referrer,
      userAgent: e.userAgent,
      occurredAt: e.occurredAt,
    })),
    crawledVsCited,
  };
}

export async function listProjectBotKeys(input: {
  projectId: string;
}): Promise<AiBotKeyItem[]> {
  return listBotKeys(input.projectId);
}

export async function createProjectBotKey(
  input: CreateAiBotKeyInput,
): Promise<AiBotCreatedKey> {
  const rawKey = generateRawBotKey();
  const keyHash = await hashBotKey(rawKey);
  const created = await insertBotKey({
    id: crypto.randomUUID(),
    projectId: input.projectId,
    label: input.label,
    keyHash,
    keyPrefix: rawKey.slice(0, 14),
    createdAt: new Date().toISOString(),
    revokedAt: null,
  });
  return { ...created, apiKey: rawKey };
}

export async function revokeProjectBotKey(
  input: RevokeAiBotKeyInput,
): Promise<{ revoked: boolean }> {
  const revoked = await revokeBotKey(
    input.projectId,
    input.keyId,
    new Date().toISOString(),
  );
  return { revoked };
}
