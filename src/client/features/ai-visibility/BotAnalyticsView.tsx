import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { RobotIcon } from "@phosphor-icons/react";
import { cssVars, Panel, Seg } from "@/client/components/optic";
import { getAiBotAnalytics } from "@/serverFunctions/ai-visibility";
import {
  AI_BOT_CATEGORY_LABELS,
  type AiBotAnalyticsResponse,
  type AiReadinessAudit,
} from "@/shared/ai-bots";
import {
  BotCrawledVsCitedSection,
  type BotCrossFilter,
} from "./BotCrawledVsCitedSection";
import { BotReadinessPanel } from "./BotReadinessPanel";
import { BotSetupPanel } from "./BotSetupPanel";
import { BotTrafficChart } from "./BotTrafficChart";
import { aiDate } from "./dates";
import { AiQueryError, aiVisibilityKey } from "./shared";

type BotDays = 7 | 30 | 90;
type BotSection = "traffic" | "crawled_vs_cited" | "readiness" | "setup";

export function BotAnalyticsView({
  projectId,
  runId,
  views,
}: {
  projectId: string;
  runId: string | undefined;
  views: ReactNode;
}) {
  const [days, setDays] = useState<BotDays>(30);
  const [section, setSection] = useState<BotSection>("traffic");
  const [pathMode, setPathMode] = useState<"top" | "errors">("top");
  const [crossFilter, setCrossFilter] = useState<BotCrossFilter>("all");
  const [audit, setAudit] = useState<AiReadinessAudit | null>(null);

  const query = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "bots", days, runId],
    queryFn: () => getAiBotAnalytics({ data: { projectId, days, runId } }),
  });

  const data = query.data;
  const ingestUrl =
    data?.ingestUrl ??
    (typeof window !== "undefined"
      ? `${window.location.origin}/api/v1/ai-bots/ingest`
      : "/api/v1/ai-bots/ingest");

  let body: ReactNode;
  if (section === "readiness") {
    body = (
      <BotReadinessPanel
        projectId={projectId}
        audit={audit}
        onAudit={setAudit}
      />
    );
  } else if (section === "setup") {
    body = <BotSetupPanel projectId={projectId} ingestUrl={ingestUrl} />;
  } else if (query.isError && !data) {
    body = (
      <div className="av-strip">
        <AiQueryError
          error={query.error}
          retry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  } else if (!data) {
    body = (
      <div className="av-bot-section o-skeleton" aria-hidden>
        <div className="av-kpi-grid">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="av-kpi-card">
              <span className="o-ghost" style={{ width: "60%" }} />
              <span className="o-ghost" style={{ width: "40%", height: 22 }} />
            </div>
          ))}
        </div>
      </div>
    );
  } else if (section === "crawled_vs_cited") {
    body = (
      <BotCrawledVsCitedSection
        data={data}
        filter={crossFilter}
        onFilter={setCrossFilter}
      />
    );
  } else {
    body = (
      <TrafficSection
        data={data}
        pathMode={pathMode}
        onPathMode={setPathMode}
        onOpenSetup={() => setSection("setup")}
      />
    );
  }

  return (
    <Panel className="o-results av-view" labelledBy="av-view-title">
      <header className="o-res-head">
        <h2 className="o-sr" id="av-view-title">
          Bot Analytics
        </h2>
        {views}
        <span className="o-grow" />
        <Seg
          label="Date range"
          size="sm"
          value={days}
          onChange={setDays}
          options={[
            { value: 7, label: "7d" },
            { value: 30, label: "30d" },
            { value: 90, label: "90d" },
          ]}
        />
      </header>
      <div className="av-toolbar">
        <Seg
          label="Bot analytics section"
          size="sm"
          value={section}
          onChange={setSection}
          options={[
            { value: "traffic", label: "Traffic" },
            { value: "crawled_vs_cited", label: "Crawled vs Cited" },
            { value: "readiness", label: "AI Readiness" },
            { value: "setup", label: "Setup & Keys" },
          ]}
        />
      </div>
      {body}
    </Panel>
  );
}

function TrafficSection({
  data,
  pathMode,
  onPathMode,
  onOpenSetup,
}: {
  data: AiBotAnalyticsResponse;
  pathMode: "top" | "errors";
  onPathMode: (mode: "top" | "errors") => void;
  onOpenSetup: () => void;
}) {
  const { summary } = data;
  const hasTraffic = summary.totalBotHits > 0 || summary.referralHits > 0;
  const paths = pathMode === "errors" ? data.errorPaths : data.topPaths;

  return (
    <div className="av-bot-section">
      <div className="av-kpi-grid">
        <article className="av-kpi-card">
          <span className="av-kpi-label">AI Bot hits</span>
          <strong className="av-kpi-value">{summary.totalBotHits}</strong>
          <span className="av-bot-meta">
            {summary.uniquePaths} unique paths
          </span>
        </article>
        <article className="av-kpi-card">
          <span className="av-kpi-label">Search &amp; fetch hits</span>
          <strong className="av-kpi-value">{summary.searchFetchHits}</strong>
          <span className="av-bot-meta">{summary.trainingHits} training</span>
        </article>
        <article className="av-kpi-card">
          <span className="av-kpi-label">AI Referrals</span>
          <strong className="av-kpi-value">{summary.referralHits}</strong>
          <span className="av-bot-meta">Human clicks from AI</span>
        </article>
        <article className="av-kpi-card">
          <span className="av-kpi-label">4xx / 5xx errors</span>
          <strong className="av-kpi-value">{summary.errorHits}</strong>
          <span className="av-bot-meta">
            {summary.errorRate == null
              ? "No crawler hits"
              : `${summary.errorRate.toFixed(1)}% of bot hits`}
          </span>
        </article>
      </div>

      {!hasTraffic ? (
        <div className="o-msg o-compact">
          <span className="o-ic">
            <RobotIcon aria-hidden />
          </span>
          <h3>No AI bot traffic ingested yet</h3>
          <p>
            Create an API key and connect your Cloudflare Worker, VPS log
            shipper, or referral beacon.
          </p>
          <div className="o-actions">
            <button
              type="button"
              className="o-btn o-btn-primary o-sm"
              onClick={onOpenSetup}
            >
              Open Setup &amp; Keys
            </button>
          </div>
        </div>
      ) : (
        <>
          <BotTrafficChart daily={data.daily} />

          <div
            className="o-tbl av-bot-tbl"
            role="table"
            aria-label="Breakdown by AI bot"
            style={cssVars({
              "--cols": "minmax(150px, 1.4fr) 110px 80px 80px 80px",
            })}
          >
            <div className="o-thead" role="row">
              <div className="o-th">Bot / Referrer</div>
              <div className="o-th">Category</div>
              <div className="o-th o-end">Hits</div>
              <div className="o-th o-end">Paths</div>
              <div className="o-th o-end">Errors</div>
            </div>
            <div className="o-tbody" role="rowgroup">
              {data.byBot.map((row) => (
                <div
                  className="o-row"
                  role="row"
                  key={`${row.botName}-${row.botCategory}`}
                >
                  <div className="o-cell">
                    <strong>{row.botName}</strong>
                  </div>
                  <div className="o-cell">
                    <span
                      className="av-pill av-bot-cat"
                      data-cat={row.botCategory}
                    >
                      {AI_BOT_CATEGORY_LABELS[row.botCategory]}
                    </span>
                  </div>
                  <div className="o-cell o-end">{row.hits}</div>
                  <div className="o-cell o-end">{row.uniquePaths}</div>
                  <div className="o-cell o-end">{row.errorHits}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="av-bot-subhead">
            <h3 className="o-sub-title">
              {pathMode === "errors"
                ? "Paths returning 4xx/5xx to AI bots"
                : "Top crawled paths"}
            </h3>
            <Seg
              label="Path mode"
              size="sm"
              value={pathMode}
              onChange={onPathMode}
              options={[
                { value: "top", label: "Top paths" },
                {
                  value: "errors",
                  label: `Errors (${data.errorPaths.length})`,
                },
              ]}
            />
          </div>
          {paths.length > 0 ? (
            <div
              className="o-tbl av-bot-tbl"
              role="table"
              aria-label="Crawled paths"
              style={cssVars({
                "--cols": "minmax(180px, 1.8fr) 80px 80px 1fr",
              })}
            >
              <div className="o-thead" role="row">
                <div className="o-th">Path</div>
                <div className="o-th o-end">Hits</div>
                <div className="o-th o-end">Errors</div>
                <div className="o-th">Bots</div>
              </div>
              <div className="o-tbody" role="rowgroup">
                {paths.map((row) => (
                  <div className="o-row" role="row" key={row.path}>
                    <div className="o-cell">
                      <code className="av-path-code">{row.path}</code>
                    </div>
                    <div className="o-cell o-end">{row.hits}</div>
                    <div className="o-cell o-end">{row.errorHits}</div>
                    <div className="o-cell av-bot-dim">
                      {row.bots.join(", ")}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="av-bot-meta">No 4xx/5xx errors in this range.</p>
          )}

          {data.recentEvents.length > 0 ? (
            <>
              <h3 className="o-sub-title">Recent events</h3>
              <div
                className="o-tbl av-bot-tbl"
                role="table"
                aria-label="Recent AI bot events"
                style={cssVars({
                  "--cols": "130px 110px minmax(140px, 1fr) 72px 140px",
                })}
              >
                <div className="o-thead" role="row">
                  <div className="o-th">Bot</div>
                  <div className="o-th">Category</div>
                  <div className="o-th">Path</div>
                  <div className="o-th o-end">Status</div>
                  <div className="o-th o-end">Time</div>
                </div>
                <div className="o-tbody" role="rowgroup">
                  {data.recentEvents.slice(0, 20).map((event) => (
                    <div className="o-row" role="row" key={event.id}>
                      <div className="o-cell">{event.botName}</div>
                      <div className="o-cell">
                        <span
                          className="av-pill av-bot-cat"
                          data-cat={event.botCategory}
                        >
                          {AI_BOT_CATEGORY_LABELS[event.botCategory]}
                        </span>
                      </div>
                      <div className="o-cell">
                        <code className="av-path-code">{event.path}</code>
                      </div>
                      <div className="o-cell o-end">{event.statusCode}</div>
                      <div className="o-cell o-end av-bot-dim">
                        {aiDate(event.occurredAt)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
