import { and, desc, eq } from "drizzle-orm";
import { chunk } from "remeda";
import { z } from "zod";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { aiRecommendations } from "@/db/schema";
import type {
  AiRecommendation,
  AiRecommendationCategory,
  AiRecommendationStatus,
} from "@/shared/ai-visibility-outreach";

const evidenceArraySchema = z.array(z.string());

function parseEvidence(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = evidenceArraySchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function toRecommendationDto(
  row: typeof aiRecommendations.$inferSelect,
): AiRecommendation {
  return {
    id: row.id,
    projectId: row.projectId,
    runId: row.runId,
    category: row.category,
    priority: row.priority,
    title: row.title,
    description: row.description,
    targetTopic: row.targetTopic,
    targetUrl: row.targetUrl,
    evidence: parseEvidence(row.evidenceJson),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listRecommendations({
  projectId,
  category,
  status,
  limit = 50,
}: {
  projectId: string;
  category?: AiRecommendationCategory;
  status?: AiRecommendationStatus;
  limit?: number;
}): Promise<AiRecommendation[]> {
  const conditions = [eq(aiRecommendations.projectId, projectId)];
  if (category) conditions.push(eq(aiRecommendations.category, category));
  if (status) conditions.push(eq(aiRecommendations.status, status));
  const rows = await db
    .select()
    .from(aiRecommendations)
    .where(and(...conditions))
    .orderBy(desc(aiRecommendations.createdAt), desc(aiRecommendations.id))
    .limit(limit);
  return rows.map(toRecommendationDto);
}

/**
 * Replaces open recommendations for a project while preserving items the user
 * already marked done or dismissed. Chunks inserts to stay under D1's 100 bind
 * parameter limit (13 columns * 7 rows = 91).
 */
export async function replaceOpenRecommendations(
  projectId: string,
  items: (typeof aiRecommendations.$inferInsert)[],
): Promise<void> {
  await runBatch((tx) => [
    tx
      .delete(aiRecommendations)
      .where(
        and(
          eq(aiRecommendations.projectId, projectId),
          eq(aiRecommendations.status, "open"),
        ),
      ),
    ...chunk(items, 7).map((rows) => tx.insert(aiRecommendations).values(rows)),
  ]);
}

export async function updateRecommendationStatus(
  projectId: string,
  id: string,
  status: AiRecommendationStatus,
  updatedAt: string,
): Promise<AiRecommendation | null> {
  const [row] = await db
    .update(aiRecommendations)
    .set({ status, updatedAt })
    .where(
      and(
        eq(aiRecommendations.id, id),
        eq(aiRecommendations.projectId, projectId),
      ),
    )
    .returning();
  return row ? toRecommendationDto(row) : null;
}
