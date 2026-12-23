import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AiBotDailyPoint } from "@/shared/ai-bots";
import { aiDay } from "./dates";

const HEIGHT = 188;
const PAD = { left: 40, right: 16, top: 10, bottom: 26 };

const COLORS = {
  searchFetch: "var(--av-mention, #2563eb)",
  training: "#009e73",
  referral: "var(--av-citation, #e69f00)",
};

function computeTicks(maxVal: number): number[] {
  if (maxVal <= 0) return [0, 1];
  const step = Math.ceil(maxVal / 4);
  return [0, step, step * 2, step * 3, step * 4];
}

/** Stacked daily bar chart of AI bot traffic (search/fetch, training, referrals). */
export function BotTrafficChart({ daily }: { daily: AiBotDailyPoint[] }) {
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

  if (!daily.length) return null;

  const maxTotal = Math.max(1, ...daily.map((d) => d.total));
  const ticks = computeTicks(maxTotal);
  const yMax = ticks[ticks.length - 1] ?? maxTotal;

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const step = plotW / daily.length;
  const barW = Math.max(2, Math.min(26, step * 0.68));
  const x = (index: number) => PAD.left + step * (index + 0.5);
  const h = (value: number) => (value / yMax) * plotH;
  const yBase = PAD.top + plotH;

  const every = Math.max(1, Math.ceil(72 / Math.max(step, 1)));
  const point = active >= 0 ? daily[active] : undefined;
  const box = boxRef.current?.getBoundingClientRect();
  const tipWidth = 196;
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
    setActive(Math.max(0, Math.min(daily.length - 1, index)));
  };

  return (
    <section className="av-sov-wrap" aria-label="Daily AI bot traffic">
      <div className="o-sub-head">
        <h3 className="o-sub-title">
          Daily AI traffic
          <span className="o-hint">Last {daily.length} days</span>
        </h3>
        <span className="av-key av-sov-key">
          <span>
            <i aria-hidden style={{ background: COLORS.searchFetch }} />
            Search &amp; fetch
          </span>
          <span>
            <i aria-hidden style={{ background: COLORS.training }} />
            Training
          </span>
          <span>
            <i aria-hidden style={{ background: COLORS.referral }} />
            Referrals
          </span>
        </span>
      </div>
      <div
        ref={boxRef}
        className="av-chart"
        tabIndex={0}
        role="img"
        aria-label={`Daily AI bot hits across ${daily.length} days`}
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
                daily.length - 1,
                current < 0
                  ? move > 0
                    ? 0
                    : daily.length - 1
                  : current + move,
              ),
            ),
          );
        }}
      >
        {width > 0 ? (
          <svg width={width} height={HEIGHT} aria-hidden>
            {ticks.map((tick) => {
              const ty = yBase - h(tick);
              return (
                <g key={tick}>
                  <line
                    className={tick === 0 ? "av-axis" : "av-grid"}
                    x1={PAD.left}
                    x2={width - PAD.right}
                    y1={ty}
                    y2={ty}
                  />
                  <text
                    className="av-tick"
                    x={PAD.left - 10}
                    y={ty}
                    textAnchor="end"
                    dominantBaseline="middle"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}
            {daily.map((d, index) => {
              const cx = x(index);
              const sfH = h(d.searchFetch);
              const trH = h(d.training);
              const rfH = h(d.referral);
              const sfY = yBase - sfH;
              const trY = sfY - trH;
              const rfY = trY - rfH;
              const dim = active >= 0 && active !== index;
              return (
                <g key={d.day} opacity={dim ? 0.45 : 1}>
                  {sfH > 0 ? (
                    <rect
                      x={cx - barW / 2}
                      y={sfY}
                      width={barW}
                      height={sfH}
                      rx={1}
                      fill={COLORS.searchFetch}
                    />
                  ) : null}
                  {trH > 0 ? (
                    <rect
                      x={cx - barW / 2}
                      y={trY}
                      width={barW}
                      height={trH}
                      rx={1}
                      fill={COLORS.training}
                    />
                  ) : null}
                  {rfH > 0 ? (
                    <rect
                      x={cx - barW / 2}
                      y={rfY}
                      width={barW}
                      height={rfH}
                      rx={1}
                      fill={COLORS.referral}
                    />
                  ) : null}
                  {index % every === 0 || index === daily.length - 1 ? (
                    <text
                      className={index === active ? "av-tick av-on" : "av-tick"}
                      x={cx}
                      y={HEIGHT - 6}
                      textAnchor="middle"
                    >
                      {aiDay(`${d.day}T12:00:00Z`)}
                    </text>
                  ) : null}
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
                      {aiDay(`${point.day}T12:00:00Z`)}
                    </span>
                    <span className="av-t-row">
                      <i style={{ background: COLORS.searchFetch }} />
                      Search &amp; fetch
                      <b>{point.searchFetch}</b>
                    </span>
                    <span className="av-t-row">
                      <i style={{ background: COLORS.training }} />
                      Training
                      <b>{point.training}</b>
                    </span>
                    <span className="av-t-row">
                      <i style={{ background: COLORS.referral }} />
                      Referrals
                      <b>{point.referral}</b>
                    </span>
                    {point.errors > 0 ? (
                      <span className="av-t-row">
                        <i style={{ background: "var(--o-bad)" }} />
                        4xx/5xx errors
                        <b>{point.errors}</b>
                      </span>
                    ) : null}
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
