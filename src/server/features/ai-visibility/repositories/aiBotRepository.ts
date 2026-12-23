import { and, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { chunk } from "remeda";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import {
  aiBotDailyStats,
  aiBotKeys,
  aiBotRecentEvents,
  projects,
} from "@/db/schema";
import type { AiBotKeyItem } from "@/shared/ai-bots";

const EVENT_RETENTION_DAYS = 14;

export async function hashBotKey(rawKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(rawKey);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function generateRawBotKey(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `oseo_bot_${hex}`;
}

export async function findActiveKeyByHash(keyHash: string): Promise<{
  id: string;
  projectId: string;
} | null> {
  const [row] = await db
    .select({ id: aiBotKeys.id, projectId: aiBotKeys.projectId })
    .from(aiBotKeys)
    .innerJoin(projects, eq(projects.id, aiBotKeys.projectId))
    .where(
      and(
        eq(aiBotKeys.keyHash, keyHash),
        isNull(aiBotKeys.revokedAt),
        isNull(projects.archivedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function listBotKeys(projectId: string): Promise<AiBotKeyItem[]> {
  return db
    .select({
      id: aiBotKeys.id,
      label: aiBotKeys.label,
      keyPrefix: aiBotKeys.keyPrefix,
      createdAt: aiBotKeys.createdAt,
      revokedAt: aiBotKeys.revokedAt,
    })
    .from(aiBotKeys)
    .where(eq(aiBotKeys.projectId, projectId))
    .orderBy(desc(aiBotKeys.createdAt));
}

export async function insertBotKey(
  values: typeof aiBotKeys.$inferInsert,
): Promise<AiBotKeyItem> {
  const [row] = await db.insert(aiBotKeys).values(values).returning({
    id: aiBotKeys.id,
    label: aiBotKeys.label,
    keyPrefix: aiBotKeys.keyPrefix,
    createdAt: aiBotKeys.createdAt,
    revokedAt: aiBotKeys.revokedAt,
  });
  return row;
}

export async function revokeBotKey(
  projectId: string,
  keyId: string,
  revokedAt: string,
): Promise<boolean> {
  const updated = await db
    .update(aiBotKeys)
    .set({ revokedAt })
    .where(
      and(
        eq(aiBotKeys.projectId, projectId),
        eq(aiBotKeys.id, keyId),
        isNull(aiBotKeys.revokedAt),
      ),
    )
    .returning({ id: aiBotKeys.id });
  return updated.length > 0;
}

export type DailyStatUpsert = Omit<
  typeof aiBotDailyStats.$inferInsert,
  "projectId"
>;
export type RecentEventInsert = Omit<
  typeof aiBotRecentEvents.$inferInsert,
  "projectId"
>;

export async function recordBotIngestBatch(
  projectId: string,
  dailyRows: DailyStatUpsert[],
  recentRows: RecentEventInsert[],
): Promise<void> {
  // Keep every batch within D1's 100-bind-parameter limit per statement and
  // small enough to stay well inside transaction limits on both dialects.
  for (const group of chunk(dailyRows, 10)) {
    await runBatch((tx) =>
      group.map((row) =>
        tx
          .insert(aiBotDailyStats)
          .values({
            id: row.id,
            projectId,
            day: row.day,
            botName: row.botName,
            botCategory: row.botCategory,
            path: row.path,
            statusClass: row.statusClass,
            hits: row.hits ?? 1,
          })
          .onConflictDoUpdate({
            target: [
              aiBotDailyStats.projectId,
              aiBotDailyStats.day,
              aiBotDailyStats.botName,
              aiBotDailyStats.path,
              aiBotDailyStats.statusClass,
            ],
            set: {
              hits: sql`${aiBotDailyStats.hits} + ${row.hits ?? 1}`,
              botCategory: row.botCategory,
            },
          }),
      ),
    );
  }

  // 9 columns per row -> max 10 rows per INSERT (90 params <= 100).
  for (const group of chunk(recentRows, 10)) {
    await db
      .insert(aiBotRecentEvents)
      .values(group.map((row) => ({ ...row, projectId })));
  }
}

export async function pruneOldBotEvents(
  now: Date,
  projectId?: string,
): Promise<void> {
  const cutoff = new Date(now);
  cutoff.setUTCDate(cutoff.getUTCDate() - EVENT_RETENTION_DAYS);
  const condition = projectId
    ? and(
        eq(aiBotRecentEvents.projectId, projectId),
        lt(aiBotRecentEvents.occurredAt, cutoff.toISOString()),
      )
    : lt(aiBotRecentEvents.occurredAt, cutoff.toISOString());
  await db.delete(aiBotRecentEvents).where(condition);
}

export async function listDailyStatsSince(projectId: string, startDay: string) {
  return db
    .select()
    .from(aiBotDailyStats)
    .where(
      and(
        eq(aiBotDailyStats.projectId, projectId),
        gte(aiBotDailyStats.day, startDay),
      ),
    );
}

export async function listRecentEvents(projectId: string, limit = 50) {
  return db
    .select()
    .from(aiBotRecentEvents)
    .where(eq(aiBotRecentEvents.projectId, projectId))
    .orderBy(desc(aiBotRecentEvents.occurredAt))
    .limit(limit);
}
