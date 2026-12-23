import { groupByProp, sort } from "remeda";
import type { AiTrendBrandShare } from "@/shared/ai-visibility";
import type { getTrendBrandMatches } from "../repositories/aiVisibilityTrendRepository";

type BrandMatchRow = Awaited<ReturnType<typeof getTrendBrandMatches>>[number];

const MAX_SOV_COMPETITORS = 5;
const round = (value: number | null) =>
  value === null ? null : Math.round(value * 10) / 10;

/** Map observationId -> 1-based position of the own brand among mentioned brands. */
export function computeOwnPositions(brandMatches: BrandMatchRow[]) {
  const byObs = new Map<string, BrandMatchRow[]>();
  for (const m of brandMatches) {
    if (m.firstMention === null) continue;
    const list = byObs.get(m.observationId) ?? [];
    list.push(m);
    byObs.set(m.observationId, list);
  }
  const positions = new Map<string, number>();
  for (const [obsId, list] of byObs) {
    const ordered = sort(
      list,
      (a, b) => (a.firstMention ?? 0) - (b.firstMention ?? 0),
    );
    const ownIndex = ordered.findIndex((item) => item.own);
    if (ownIndex >= 0) positions.set(obsId, ownIndex + 1);
  }
  return positions;
}

/** Build per-run Share of Voice series for own brand + top competitors. */
export function computeBrandShares(
  runs: { id: string; createdAt: string }[],
  brandMatches: BrandMatchRow[],
  split: string,
): {
  brandShares: AiTrendBrandShare[];
  ownShareByRun: Map<string, number | null>;
} {
  const byRun = groupByProp(brandMatches, "runId");
  const totalsByRun = new Map<string, number>();
  const mentionsByRunBrand = new Map<string, Map<string, number>>();
  const brandMeta = new Map<
    string,
    {
      domain: string;
      name: string;
      own: boolean;
      periodMentions: number;
      allMentions: number;
    }
  >();
  const ownShareByRun = new Map<string, number | null>();

  for (const run of runs) {
    const matches = byRun[run.id] ?? [];
    const inCurrent = run.createdAt > split;
    let totalMentions = 0;
    const perBrand = new Map<string, number>();
    for (const m of matches) {
      const existing = brandMeta.get(m.domain) ?? {
        domain: m.domain,
        name: m.name || m.domain,
        own: m.own,
        periodMentions: 0,
        allMentions: 0,
      };
      if (m.own) existing.own = true;
      if (m.mentioned) {
        totalMentions++;
        perBrand.set(m.domain, (perBrand.get(m.domain) ?? 0) + 1);
        existing.allMentions++;
        if (inCurrent) existing.periodMentions++;
      }
      brandMeta.set(m.domain, existing);
    }
    totalsByRun.set(run.id, totalMentions);
    mentionsByRunBrand.set(run.id, perBrand);
    const ownDomain = [...brandMeta.values()].find((b) => b.own)?.domain;
    const ownMentions = ownDomain ? (perBrand.get(ownDomain) ?? 0) : 0;
    ownShareByRun.set(
      run.id,
      ownDomain && totalMentions
        ? round((ownMentions / totalMentions) * 100)
        : null,
    );
  }

  const currentRuns = runs.filter((run) => run.createdAt > split);
  const picked = sort(
    [...brandMeta.values()],
    (a, b) =>
      Number(b.own) - Number(a.own) ||
      b.periodMentions - a.periodMentions ||
      b.allMentions - a.allMentions ||
      a.name.localeCompare(b.name),
  ).slice(0, 1 + MAX_SOV_COMPETITORS);

  const brandShares: AiTrendBrandShare[] = picked.map((brand) => {
    const series = currentRuns.map((run) => {
      const mentions = mentionsByRunBrand.get(run.id)?.get(brand.domain) ?? 0;
      const total = totalsByRun.get(run.id) ?? 0;
      return {
        runId: run.id,
        createdAt: run.createdAt,
        share: total ? round((mentions / total) * 100) : null,
        mentions,
      };
    });
    let latestShare: number | null = null;
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].share !== null) {
        latestShare = series[i].share;
        break;
      }
    }
    return {
      domain: brand.domain,
      name: brand.name,
      own: brand.own,
      latestShare,
      series,
    };
  });

  return { brandShares, ownShareByRun };
}
