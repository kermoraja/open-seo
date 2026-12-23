import { cssVars, Seg } from "@/client/components/optic";
import type {
  AiBotAnalyticsResponse,
  AiCrawledVsCitedStatus,
} from "@/shared/ai-bots";

export type BotCrossFilter = "all" | AiCrawledVsCitedStatus;

const CROSS_LABELS: Record<AiCrawledVsCitedStatus, string> = {
  crawled_and_cited: "Crawled & cited",
  crawled_not_cited: "Crawled, not cited",
  cited_not_crawled: "Cited, not crawled",
};

export function BotCrawledVsCitedSection({
  data,
  filter,
  onFilter,
}: {
  data: AiBotAnalyticsResponse;
  filter: BotCrossFilter;
  onFilter: (next: BotCrossFilter) => void;
}) {
  const rows = data.crawledVsCited.filter(
    (row) => filter === "all" || row.status === filter,
  );
  return (
    <div className="av-bot-section">
      <div className="av-bot-subhead">
        <div>
          <h3 className="o-sub-title">Crawled vs Cited</h3>
          <p className="av-bot-meta">
            Compares AI crawler hits against your domain&rsquo;s citations in
            the selected tracking run.
          </p>
        </div>
        <Seg
          label="Cross-table filter"
          size="sm"
          value={filter}
          onChange={onFilter}
          options={[
            { value: "all", label: "All" },
            { value: "crawled_not_cited", label: "Crawled only" },
            { value: "cited_not_crawled", label: "Cited only" },
            { value: "crawled_and_cited", label: "Both" },
          ]}
        />
      </div>
      {!rows.length ? (
        <div className="o-msg o-compact">
          <h3>No matching pages</h3>
          <p>
            Ingest AI bot logs or select a tracking run with citations to
            compare crawled and cited pages.
          </p>
        </div>
      ) : (
        <div
          className="o-tbl av-bot-tbl"
          role="table"
          aria-label="Crawled vs Cited pages"
          style={cssVars({
            "--cols": "minmax(180px, 1.8fr) 88px 88px 140px 1fr",
          })}
        >
          <div className="o-thead" role="row">
            <div className="o-th">Path</div>
            <div className="o-th o-end">Bot hits</div>
            <div className="o-th o-end">Citations</div>
            <div className="o-th">Status</div>
            <div className="o-th">Bots</div>
          </div>
          <div className="o-tbody" role="rowgroup">
            {rows.map((row) => (
              <div className="o-row" role="row" key={row.path}>
                <div className="o-cell">
                  <code className="av-path-code">{row.path}</code>
                </div>
                <div className="o-cell o-end">{row.crawlerHits}</div>
                <div className="o-cell o-end">{row.citationCount}</div>
                <div className="o-cell">
                  <span
                    className="av-pill av-cross-pill"
                    data-status={row.status}
                  >
                    {CROSS_LABELS[row.status]}
                  </span>
                </div>
                <div className="o-cell av-bot-dim">
                  {row.bots.length ? row.bots.join(", ") : "–"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
