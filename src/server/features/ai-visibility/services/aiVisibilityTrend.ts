import { groupByProp } from "remeda";
import { computeVisibilityScore } from "@/shared/ai-visibility-results";
import type {
  AiEngine,
  AiSentimentSummary,
  AiTrend,
  AiTrendComparison,
  AiTrendCoverage,
  AiTrendMetric,
} from "@/shared/ai-visibility";
import {
  aiEngineSchema,
  type AiTrendBreakdownInput,
  type AiTrendInput,
} from "@/types/schemas/ai-visibility";
import {
  getTrendBrandMatches,
  getTrendBreakdown,
  getTrendObservations,
  listTrendRuns,
} from "../repositories/aiVisibilityTrendRepository";
import {
  computeBrandShares,
  computeOwnPositions,
} from "./aiVisibilityTrendShares";

/** Below this share of planned answers collected in either period, hide the change. */
const MIN_COVERAGE = 0.9;
const DAY_MS = 86_400_000;

/** Anchor the export to the period already on screen, even if the page has been open a while. */
export async function loadAiTrendBreakdown({
  projectId,
  days,
  end,
}: AiTrendBreakdownInput) {
  const start = new Date(Date.parse(end) - days * DAY_MS).toISOString();
  const { brands, pages } = await getTrendBreakdown(projectId, start, end);
  const total = brands.reduce((sum, brand) => sum + brand.mentions, 0);
  return {
    brands: brands.map((brand) => ({
      ...brand,
      share: total ? (100 * brand.mentions) / total : null,
    })),
    pages,
  };
}

type TrendRow = Awaited<ReturnType<typeof getTrendObservations>>[number];
interface Tally {
  answers: number;
  mentions: number;
  citations: number;
  visibilityTotal: number;
}
interface Cell extends Tally {
  engine: AiEngine;
}
type Cells = Map<string, Cell>;
type Rate = (tally: Tally) => number | null;

function answered(row: TrendRow) {
  return row.status === "completed" && row.hasAnswer === 1;
}

function emptyCoverage(): AiTrendCoverage {
  return { runs: 0, expected: 0, answered: 0, noAnswer: 0, failed: 0 };
}

function addCoverage(coverage: AiTrendCoverage, rows: TrendRow[]) {
  coverage.runs++;
  for (const row of rows) {
    coverage.expected++;
    if (answered(row)) coverage.answered++;
    else if (row.status === "completed") coverage.noAnswer++;
    else coverage.failed++;
  }
}

/** Adds answered rows only: failed or empty collections never count as absent. */
function addAnswer(
  tally: Tally,
  row: TrendRow,
  ownPositions: Map<string, number>,
) {
  if (!answered(row)) return;
  tally.answers++;
  if (row.mentioned) tally.mentions++;
  if (row.cited) tally.citations++;
  tally.visibilityTotal += computeVisibilityScore({
    mentioned: Boolean(row.mentioned),
    cited: Boolean(row.cited),
    position: row.observationId
      ? (ownPositions.get(row.observationId) ?? null)
      : null,
  });
}

function emptyTally(): Tally {
  return { answers: 0, mentions: 0, citations: 0, visibilityTotal: 0 };
}

const mentionRate: Rate = (c) =>
  c.answers ? (c.mentions / c.answers) * 100 : null;
const citationRate: Rate = (c) =>
  c.answers ? (c.citations / c.answers) * 100 : null;
const visibilityScoreRate: Rate = (c) =>
  c.answers ? c.visibilityTotal / c.answers : null;

/**
 * A cell is one prompt, engine, collection market and own-brand identity.
 * New prompts, engines, markets or brand edits start new cells.
 */
function cellKey(
  row: TrendRow,
  run: { locationCode: number; languageCode: string },
) {
  return [
    row.promptId,
    row.engine,
    run.locationCode,
    run.languageCode,
    row.brandName,
    row.brandDomain,
  ].join("|");
}

function rates(cells: Cells, rate: Rate) {
  const result = new Map<string, number>();
  for (const [key, cell] of cells) {
    const value = rate(cell);
    if (value !== null) result.set(key, value);
  }
  return result;
}

/** Cells with a rate in both periods. */
function matchedKeys(current: Cells, previous: Cells, rate: Rate) {
  const before = rates(previous, rate);
  return new Set([...rates(current, rate).keys()].filter((k) => before.has(k)));
}

function mean(values: number[]) {
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : null;
}

const round = (value: number | null) =>
  value === null ? null : Math.round(value * 10) / 10;

function metric(current: Cells, previous: Cells, rate: Rate): AiTrendMetric {
  const now = rates(current, rate);
  const before = rates(previous, rate);
  const matched = [...now.keys()].filter((key) => before.has(key));
  // Without matched cells there is no comparison, so current covers every cell.
  const currentValue = matched.length
    ? mean(matched.map((key) => now.get(key) ?? 0))
    : mean([...now.values()]);
  const previousValue = mean(matched.map((key) => before.get(key) ?? 0));
  return {
    current: round(currentValue),
    previous: round(previousValue),
    change:
      currentValue !== null && previousValue !== null
        ? round(currentValue - previousValue)
        : null,
    matchedCells: matched.length,
    currentCells: now.size,
    previousCells: before.size,
  };
}

function engineCells(cells: Cells, engine: AiEngine): Cells {
  return new Map([...cells].filter(([, cell]) => cell.engine === engine));
}

const complete = (part: number, total: number) =>
  total > 0 && part / total >= MIN_COVERAGE;

function comparison(
  current: AiTrendCoverage,
  previous: AiTrendCoverage,
  matchedCells: number,
): AiTrendComparison {
  if (!current.runs) return "no_data";
  if (!previous.runs) return "no_previous";
  if (!matchedCells) return "scope_changed";
  return complete(current.answered, current.expected) &&
    complete(previous.answered, previous.expected)
    ? "comparable"
    : "incomplete";
}

/** Run rate over the given cells, or over every cell when none match. */
function runRate(
  rows: { key: string; row: TrendRow }[],
  matched: Set<string>,
  rate: Rate,
  ownPositions: Map<string, number>,
) {
  const tally = emptyTally();
  for (const { key, row } of rows)
    if (!matched.size || matched.has(key)) addAnswer(tally, row, ownPositions);
  return round(rate(tally));
}

/**
 * Compares the latest `days` with the `days` before on neutral prompts from
 * finished runs from every trigger. Each period rate is the mean of cell
 * rates over cells collected in both periods.
 */
export async function loadAiTrend(input: AiTrendInput): Promise<AiTrend> {
  const end = Date.now();
  const split = new Date(end - input.days * DAY_MS).toISOString();
  const start = new Date(end - 2 * input.days * DAY_MS).toISOString();
  const through = new Date(end).toISOString();
  const runs = await listTrendRuns(input.projectId, start, through);
  const runIds = runs.map((run) => run.id);
  const [observations, brandMatches] = await Promise.all([
    getTrendObservations(runIds),
    getTrendBrandMatches(runIds),
  ]);
  const ownPositions = computeOwnPositions(brandMatches);
  const { brandShares, ownShareByRun } = computeBrandShares(
    runs,
    brandMatches,
    split,
  );
  const rowsByRun = groupByProp(observations, "runId");
  const periods = {
    current: { cells: new Map() as Cells, coverage: emptyCoverage() },
    previous: { cells: new Map() as Cells, coverage: emptyCoverage() },
  };
  const sentiment: AiSentimentSummary = {
    currentScore: null,
    positive: 0,
    neutral: 0,
    negative: 0,
    analyzed: 0,
  };
  let sentimentScoreSum = 0;
  let sentimentScoreCount = 0;

  const runRows = runs.map((run) => {
    const inCurrent = run.createdAt > split;
    const period = inCurrent ? periods.current : periods.previous;
    const all = rowsByRun[run.id] ?? [];
    // Prompts that name the brand would always mention it.
    const rows = all.filter((row) => !row.branded);
    const coverage = emptyCoverage();
    addCoverage(coverage, rows);
    addCoverage(period.coverage, rows);
    const keyed = rows.map((row) => ({ key: cellKey(row, run), row }));
    for (const { key, row } of keyed) {
      const cell = period.cells.get(key) ?? {
        engine: row.engine,
        ...emptyTally(),
      };
      addAnswer(cell, row, ownPositions);
      period.cells.set(key, cell);
      if (inCurrent && answered(row) && row.mentioned && row.sentiment) {
        sentiment.analyzed++;
        if (row.sentiment === "positive") sentiment.positive++;
        else if (row.sentiment === "neutral") sentiment.neutral++;
        else if (row.sentiment === "negative") sentiment.negative++;
        if (row.sentimentScore !== null && row.sentimentScore !== undefined) {
          sentimentScoreSum += row.sentimentScore;
          sentimentScoreCount++;
        }
      }
    }
    return { run, coverage, keyed };
  });
  sentiment.currentScore = sentimentScoreCount
    ? Math.round(sentimentScoreSum / sentimentScoreCount)
    : null;

  const { current, previous } = periods;
  const mentions = metric(current.cells, previous.cells, mentionRate);
  const citations = metric(current.cells, previous.cells, citationRate);
  const visibilityScore = metric(
    current.cells,
    previous.cells,
    visibilityScoreRate,
  );
  const status = comparison(
    current.coverage,
    previous.coverage,
    Math.max(mentions.matchedCells, citations.matchedCells),
  );
  // Rates stay visible in every state; only a fair comparison shows a change.
  const shown = (value: AiTrendMetric) => ({
    ...value,
    change: status === "comparable" ? value.change : null,
  });
  const engines = new Set(
    [...current.cells.values(), ...previous.cells.values()].map(
      (cell) => cell.engine,
    ),
  );
  // The chart uses the same matched cells as the comparison.
  const matched = {
    mention: matchedKeys(current.cells, previous.cells, mentionRate),
    citation: matchedKeys(current.cells, previous.cells, citationRate),
    visibility: matchedKeys(current.cells, previous.cells, visibilityScoreRate),
  };
  return {
    days: input.days,
    comparison: status,
    current: {
      start: split,
      end: through,
      coverage: current.coverage,
    },
    previous: { start, end: split, coverage: previous.coverage },
    mentions: shown(mentions),
    citations: shown(citations),
    visibilityScore: shown(visibilityScore),
    sentiment,
    brandShares,
    engines: aiEngineSchema.options
      .filter((engine) => engines.has(engine))
      .map((engine) => {
        const now = engineCells(current.cells, engine);
        const before = engineCells(previous.cells, engine);
        return {
          engine,
          mentions: shown(metric(now, before, mentionRate)),
          citations: shown(metric(now, before, citationRate)),
        };
      }),
    runs: runRows.map(({ run, coverage, keyed }) => ({
      runId: run.id,
      createdAt: run.createdAt,
      mentionRate: runRate(keyed, matched.mention, mentionRate, ownPositions),
      citationRate: runRate(
        keyed,
        matched.citation,
        citationRate,
        ownPositions,
      ),
      visibilityScore: runRate(
        keyed,
        matched.visibility,
        visibilityScoreRate,
        ownPositions,
      ),
      shareOfVoice: ownShareByRun.get(run.id) ?? null,
      coverage,
    })),
  };
}
