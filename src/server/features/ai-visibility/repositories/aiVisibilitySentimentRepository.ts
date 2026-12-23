import { and, asc, countDistinct, eq, inArray, isNull, ne } from "drizzle-orm";
import { chunk } from "remeda";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { aiMatches, aiObservations } from "@/db/schema";

/** Observations in a run that have mentioned brands not yet analyzed for sentiment. */
export async function listUnanalyzedSentimentObservations(
  runId: string,
  limit: number,
) {
  if (limit <= 0) return [];
  const obsIds = (
    await db
      .selectDistinct({ id: aiObservations.id })
      .from(aiObservations)
      .innerJoin(aiMatches, eq(aiMatches.observationId, aiObservations.id))
      .where(
        and(
          eq(aiObservations.runId, runId),
          eq(aiObservations.status, "completed"),
          ne(aiObservations.answerMarkdown, ""),
          eq(aiMatches.mentioned, true),
          isNull(aiMatches.sentimentAnalyzedAt),
        ),
      )
      .orderBy(asc(aiObservations.id))
      .limit(limit)
  ).map((row) => row.id);
  if (!obsIds.length) return [];
  const [observations, matches] = await Promise.all([
    db
      .select({
        id: aiObservations.id,
        answerMarkdown: aiObservations.answerMarkdown,
      })
      .from(aiObservations)
      .where(inArray(aiObservations.id, obsIds)),
    db
      .select({
        id: aiMatches.id,
        observationId: aiMatches.observationId,
        name: aiMatches.name,
        domain: aiMatches.domain,
        own: aiMatches.own,
      })
      .from(aiMatches)
      .where(
        and(
          inArray(aiMatches.observationId, obsIds),
          eq(aiMatches.mentioned, true),
          isNull(aiMatches.sentimentAnalyzedAt),
        ),
      ),
  ]);
  const matchesByObs = new Map<
    string,
    { id: string; name: string; domain: string; own: boolean }[]
  >();
  for (const m of matches) {
    const list = matchesByObs.get(m.observationId) ?? [];
    list.push({ id: m.id, name: m.name, domain: m.domain, own: m.own });
    matchesByObs.set(m.observationId, list);
  }
  return observations
    .filter((o): o is { id: string; answerMarkdown: string } =>
      Boolean(o.answerMarkdown),
    )
    .map((o) => ({
      observationId: o.id,
      answerMarkdown: o.answerMarkdown,
      matches: matchesByObs.get(o.id) ?? [],
    }))
    .filter((item) => item.matches.length > 0);
}

export async function countUnanalyzedSentimentObservations(runId: string) {
  const [row] = await db
    .select({ total: countDistinct(aiObservations.id) })
    .from(aiObservations)
    .innerJoin(aiMatches, eq(aiMatches.observationId, aiObservations.id))
    .where(
      and(
        eq(aiObservations.runId, runId),
        eq(aiObservations.status, "completed"),
        ne(aiObservations.answerMarkdown, ""),
        eq(aiMatches.mentioned, true),
        isNull(aiMatches.sentimentAnalyzedAt),
      ),
    );
  return row?.total ?? 0;
}

export async function updateMatchSentiments(
  updates: {
    id: string;
    sentiment: "positive" | "neutral" | "negative";
    sentimentScore: number;
    sentimentSummary: string | null;
    sentimentAnalyzedAt: string;
  }[],
) {
  if (!updates.length) return;
  for (const batch of chunk(updates, 20)) {
    await runBatch((tx) =>
      batch.map((item) =>
        tx
          .update(aiMatches)
          .set({
            sentiment: item.sentiment,
            sentimentScore: item.sentimentScore,
            sentimentSummary: item.sentimentSummary,
            sentimentAnalyzedAt: item.sentimentAnalyzedAt,
          })
          .where(eq(aiMatches.id, item.id)),
      ),
    );
  }
}
