import { sort } from "remeda";
import type {
  AiBrandSummary,
  AiEngine,
  AiTrackerState,
  AiObservationRow,
  AiResults,
  AiTopicSummary,
} from "./ai-visibility";

/** Composite 0–100 score for one brand in one answered AI response. */
export function computeVisibilityScore({
  mentioned,
  cited,
  position,
}: {
  mentioned: boolean;
  cited: boolean;
  position: number | null;
}): number {
  if (!mentioned && !cited) return 0;
  const mentionBase = mentioned ? 55 : 0;
  const positionBonus =
    mentioned && position !== null && position >= 1
      ? Math.max(0, 25 - (position - 1) * 5)
      : 0;
  const citationBonus = cited ? 20 : 0;
  return mentionBase + positionBonus + citationBonus;
}

/** Mention and citation rates over answered collections, one row per brand. */
export function summarizeAiBrands(rows: AiObservationRow[]): AiBrandSummary[] {
  const summaries = new Map<
    string,
    AiBrandSummary & { visibilityTotal: number }
  >();
  for (const row of rows) {
    if (row.answerStatus !== "answered") continue;
    // Position = order of each brand's first mention in this answer.
    const mentionOrder = sort(
      row.brands.filter((b) => b.firstMention !== null),
      (a, b) => (a.firstMention ?? 0) - (b.firstMention ?? 0),
    ).map((b) => b.domain);
    for (const b of row.brands) {
      const summary = summaries.get(b.domain) ?? {
        name: b.name,
        domain: b.domain,
        own: b.own,
        answers: 0,
        mentions: 0,
        citations: 0,
        positionTotal: 0,
        positionCount: 0,
        positiveCount: 0,
        neutralCount: 0,
        negativeCount: 0,
        sentimentScoreTotal: 0,
        sentimentScoreCount: 0,
        visibilityScore: null,
        visibilityTotal: 0,
      };
      summary.answers++;
      if (b.mentioned) summary.mentions++;
      if (b.cited) summary.citations++;
      const position = mentionOrder.indexOf(b.domain) + 1;
      if (position > 0) {
        summary.positionTotal += position;
        summary.positionCount++;
      }
      summary.visibilityTotal += computeVisibilityScore({
        mentioned: b.mentioned,
        cited: b.cited,
        position: position > 0 ? position : null,
      });
      if (b.sentiment === "positive") summary.positiveCount++;
      else if (b.sentiment === "neutral") summary.neutralCount++;
      else if (b.sentiment === "negative") summary.negativeCount++;
      if (b.sentimentScore !== null) {
        summary.sentimentScoreTotal += b.sentimentScore;
        summary.sentimentScoreCount++;
      }
      summaries.set(b.domain, summary);
    }
  }
  return sort(
    [...summaries.values()].map(({ visibilityTotal, ...summary }) => ({
      ...summary,
      visibilityScore: summary.answers
        ? Math.round((visibilityTotal / summary.answers) * 10) / 10
        : null,
    })),
    (a, b) => Number(b.own) - Number(a.own) || a.name.localeCompare(b.name),
  );
}

/**
 * Per-topic breakdown on non-branded prompts for the selected engines.
 * Weakest topics appear first so optimization priorities stand out.
 */
export function summarizeAiTopics(
  rows: AiObservationRow[],
  engines: AiEngine[],
): AiTopicSummary[] {
  const byTopic = new Map<string, AiObservationRow[]>();
  for (const row of rows) {
    if (row.branded || !engines.includes(row.engine)) continue;
    const list = byTopic.get(row.topic) ?? [];
    list.push(row);
    byTopic.set(row.topic, list);
  }
  const topics: AiTopicSummary[] = [];
  for (const [topic, topicRows] of byTopic) {
    const promptIds = new Set(topicRows.map((r) => r.promptId));
    const brandSummaries = summarizeAiBrands(topicRows);
    const own = brandSummaries.find((b) => b.own);
    const totalMentions = brandSummaries.reduce(
      (sum, b) => sum + b.mentions,
      0,
    );
    topics.push({
      topic,
      promptCount: promptIds.size,
      answers: own?.answers ?? 0,
      ownMentions: own?.mentions ?? 0,
      ownCitations: own?.citations ?? 0,
      shareOfVoice:
        own && totalMentions
          ? Math.round((own.mentions / totalMentions) * 100)
          : null,
      avgPosition:
        own && own.positionCount
          ? Math.round((own.positionTotal / own.positionCount) * 10) / 10
          : null,
      visibilityScore: own?.visibilityScore ?? null,
      sentimentScore:
        own && own.sentimentScoreCount
          ? Math.round(own.sentimentScoreTotal / own.sentimentScoreCount)
          : null,
      positiveCount: own?.positiveCount ?? 0,
      neutralCount: own?.neutralCount ?? 0,
      negativeCount: own?.negativeCount ?? 0,
    });
  }
  return sort(
    topics,
    (a, b) =>
      (a.visibilityScore ?? Infinity) - (b.visibilityScore ?? Infinity) ||
      a.topic.localeCompare(b.topic),
  );
}

export function aiAnswerCoverage(
  rows: AiObservationRow[],
): AiResults["coverage"] {
  return {
    expected: rows.length,
    completed: rows.filter((o) => o.answerStatus === "answered").length,
    noAnswer: rows.filter((o) => o.answerStatus === "no_answer").length,
    failed: rows.filter((o) => o.status === "failed").length,
    pending: rows.filter((o) => o.status === "pending").length,
  };
}

/**
 * Brands ranked by how often the latest run's answers name them, like the
 * server's competitor summary: non-branded prompts only, so prompts that name
 * you don't inflate your share.
 */
export function brandShares(rows: AiObservationRow[], engines: AiEngine[]) {
  const scoped = rows.filter(
    (row) => !row.branded && engines.includes(row.engine),
  );
  const summaries = sort(
    summarizeAiBrands(scoped),
    (a, b) => b.mentions - a.mentions || Number(b.own) - Number(a.own),
  );
  const total = summaries.reduce((sum, brand) => sum + brand.mentions, 0);
  return { scoped, summaries, total };
}

export function shareOfVoice(
  rows: AiObservationRow[] | undefined,
  state: Pick<AiTrackerState, "engines">,
) {
  if (!rows?.length) return null;
  const { summaries, total } = brandShares(rows, state.engines);
  const index = summaries.findIndex((brand) => brand.own);
  const own = summaries[index];
  if (!own || !total) return null;
  return {
    share: Math.round((own.mentions / total) * 100),
    rank: index + 1,
    brands: summaries.length,
  };
}
