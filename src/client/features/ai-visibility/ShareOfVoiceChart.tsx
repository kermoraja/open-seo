import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AiTrend, AiTrendBrandShare } from "@/shared/ai-visibility";
import { aiDate, aiDay } from "./dates";

const HEIGHT = 188;
const PAD = { left: 40, right: 16, top: 10, bottom: 26 };
const TICKS = [0, 25, 50, 75, 100];
const COMPETITOR_COLORS = [
  "#e69f00",
  "#009e73",
  "#cc79a7",
  "#d55e00",
  "#56b4e9",
];

type DayPoint = {
  day: string;
  time: number;
  values: { domain: string; share: number | null; mentions: number }[];
};

function buildDayPoints(brandShares: AiTrendBrandShare[]): DayPoint[] {
  const own = brandShares.find((b) => b.own) ?? brandShares[0];
  if (!own?.series.length) return [];
  const bestByDay = new Map<
    string,
    { runId: string; createdAt: string; totalMentions: number }
  >();
  for (let i = 0; i < own.series.length; i++) {
    const point = own.series[i];
    const day = new Date(point.createdAt).toDateString();
    const totalMentions = brandShares.reduce(
      (sum, brand) => sum + (brand.series[i]?.mentions ?? 0),
      0,
    );
    const best = bestByDay.get(day);
    if (!best || totalMentions >= best.totalMentions) {
      bestByDay.set(day, {
        runId: point.runId,
        createdAt: point.createdAt,
        totalMentions,
      });
    }
  }
  const indexByRun = new Map(own.series.map((p, i) => [p.runId, i]));
  return [...bestByDay.entries()].map(([day, info]) => {
    const idx = indexByRun.get(info.runId) ?? 0;
    return {
      day,
      time: Date.parse(info.createdAt),
      values: brandShares.map((brand) => ({
        domain: brand.domain,
        share: brand.series[idx]?.share ?? null,
        mentions: brand.series[idx]?.mentions ?? 0,
      })),
    };
  });
}

function brandColor(brand: AiTrendBrandShare, index: number) {
  if (brand.own) return "var(--av-mention, #2563eb)";
  return COMPETITOR_COLORS[(index - 1) % COMPETITOR_COLORS.length] ?? "#888";
}

/** Multi-line Share of Voice chart comparing your brand against top competitors over time. */
export function ShareOfVoiceChart({ trend }: { trend: AiTrend }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(-1);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const brandShares = trend.brandShares;
  const points = buildDayPoints(brandShares);
  if (!brandShares.length || !points.length) return null;

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const step = points.length ? plotW / points.length : 0;
  const x = (index: number) => PAD.left + step * (index + 0.5);
  const y = (value: number) => PAD.top + plotH - (value / 100) * plotH;

  const linePath = (brandIndex: number) => {
    let d = "";
    let open = false;
    points.forEach((point, i) => {
      const value = point.values[brandIndex]?.share;
      if (value == null) {
        open = false;
        return;
      }
      d += `${open ? "L" : "M"}${x(i).toFixed(1)},${y(value).toFixed(1)}`;
      open = true;
    });
    return d;
  };

  const every = Math.max(1, Math.ceil(90 / Math.max(step, 1)));
  const point = active >= 0 ? points[active] : undefined;
  const box = boxRef.current?.getBoundingClientRect();
  const tipWidth = 212;
  const tip =
    point && box
      ? {
          x: Math.min(
            Math.max(box.left + x(active) - tipWidth / 2, box.left - 8),
            box.right - tipWidth + 8,
          ),
          y: box.top + PAD.top + 8,
        }
      : null;

  const pick = (clientX: number) => {
    if (!box || !step) return;
    const index = Math.floor((clientX - box.left - PAD.left) / step);
    setActive(Math.max(0, Math.min(points.length - 1, index)));
  };

  return (
    <section className="av-sov-wrap" aria-label="Share of voice over time">
      <div className="o-sub-head">
        <h3 className="o-sub-title">
          Share of voice over time
          <span className="o-hint">Last {trend.days} days</span>
        </h3>
        <span className="av-key av-sov-key">
          {brandShares.map((brand, index) => (
            <span key={brand.domain}>
              <i aria-hidden style={{ background: brandColor(brand, index) }} />
              {brand.name}
            </span>
          ))}
        </span>
      </div>
      <div
        ref={boxRef}
        className="av-chart av-sov-chart"
        tabIndex={0}
        role="img"
        aria-label={`Share of voice trend for ${brandShares.map((b) => b.name).join(", ")} across ${points.length} ${points.length === 1 ? "run" : "runs"}`}
        onMouseMove={(event) => pick(event.clientX)}
        onMouseLeave={() => setActive(-1)}
        onBlur={() => setActive(-1)}
        onKeyDown={(event) => {
          const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!move) return;
          event.preventDefault();
          setActive((current) =>
            Math.max(
              0,
              Math.min(
                points.length - 1,
                current < 0
                  ? move > 0
                    ? 0
                    : points.length - 1
                  : current + move,
              ),
            ),
          );
        }}
      >
        {width > 0 ? (
          <svg width={width} height={HEIGHT} aria-hidden>
            {TICKS.map((tick) => (
              <g key={tick}>
                <line
                  className={tick === 0 ? "av-axis" : "av-grid"}
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text
                  className="av-tick"
                  x={PAD.left - 10}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {tick}%
                </text>
              </g>
            ))}
            {points.map((p, index) =>
              index % every === 0 ||
              (index === points.length - 1 && points.length <= 6) ? (
                <text
                  key={p.day}
                  className={index === active ? "av-tick av-on" : "av-tick"}
                  x={x(index)}
                  y={HEIGHT - 6}
                  textAnchor="middle"
                >
                  {aiDay(p.time)}
                </text>
              ) : null,
            )}
            {point ? (
              <line
                className="av-guide"
                x1={x(active)}
                x2={x(active)}
                y1={PAD.top}
                y2={y(0)}
              />
            ) : null}
            {brandShares.map((brand, bIndex) => {
              const color = brandColor(brand, bIndex);
              return (
                <g key={brand.domain}>
                  <path
                    className="av-line"
                    d={linePath(bIndex)}
                    style={{
                      stroke: color,
                      strokeWidth: brand.own ? 2.4 : 1.7,
                      opacity: brand.own ? 1 : 0.85,
                    }}
                  />
                  {points.map((p, i) => {
                    const value = p.values[bIndex]?.share;
                    if (value == null) return null;
                    if (points.length > 40 && i !== active) return null;
                    return (
                      <circle
                        key={`${brand.domain}-${p.day}`}
                        className="av-dot"
                        cx={x(i)}
                        cy={y(value)}
                        r={i === active ? 4 : brand.own ? 3 : 2.5}
                        style={{ fill: color, stroke: color }}
                      />
                    );
                  })}
                </g>
              );
            })}
          </svg>
        ) : null}
        {typeof document !== "undefined"
          ? createPortal(
              <div
                className="o-tip av-tip o-lens"
                data-on={tip ? "" : undefined}
                aria-hidden
                style={
                  tip
                    ? { transform: `translate(${tip.x}px, ${tip.y}px)` }
                    : undefined
                }
              >
                {point ? (
                  <>
                    <span className="o-t-m">
                      {aiDate(new Date(point.time).toISOString())}
                    </span>
                    {brandShares.map((brand, index) => {
                      const entry = point.values[index];
                      return (
                        <span key={brand.domain} className="av-t-row">
                          <i style={{ background: brandColor(brand, index) }} />
                          {brand.name}
                          <b>
                            {entry?.share == null
                              ? "–"
                              : `${Math.round(entry.share)}%`}
                          </b>
                        </span>
                      );
                    })}
                  </>
                ) : null}
              </div>,
              document.body,
            )
          : null}
      </div>
    </section>
  );
}
