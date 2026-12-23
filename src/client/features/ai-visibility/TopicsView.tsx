import { useRef, useState, type ReactNode } from "react";
import { FoldersIcon } from "@phosphor-icons/react";
import { cssVars, Panel, RateBar } from "@/client/components/optic";
import type {
  AiEngine,
  AiObservationRow,
  AiTopicSummary,
  AiTrackerState,
} from "@/shared/ai-visibility";
import { summarizeAiTopics } from "@/shared/ai-visibility-results";
import { EngineFilter } from "./EngineFilter";
import { pct, useWidth } from "./marks";
import { SentimentBadge, sentimentFromScore } from "./SentimentBadge";
import { AiQueryError } from "./shared";

/** Per-topic breakdown: weakest visibility score first so gaps stand out. */
export function TopicsView({
  state,
  runId,
  rows,
  loading,
  error,
  retry,
  collecting,
  views,
}: {
  state: AiTrackerState;
  runId: string | undefined;
  rows: AiObservationRow[] | undefined;
  loading: boolean;
  error: unknown;
  retry: () => void;
  collecting: boolean;
  views: ReactNode;
}) {
  const [selected, setSelected] = useState<AiEngine[] | null>(null);
  const engines = selected ?? state.engines;
  const boxRef = useRef<HTMLDivElement>(null);
  const width = useWidth(boxRef);
  const showDetail = width >= 720;
  const showSentiment = width >= 880;
  const topics = summarizeAiTopics(rows ?? [], engines);
  const tracks = [
    "minmax(160px, 1.5fr)",
    "68px",
    "minmax(130px, 1fr)",
    "88px",
    ...(showDetail ? ["84px", "76px", "84px"] : []),
    ...(showSentiment ? ["116px"] : []),
  ].join(" ");

  let body: ReactNode;
  if (!runId) {
    body = (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <FoldersIcon aria-hidden />
        </span>
        <h3>No topic metrics yet</h3>
        <p>Run your prompts to see visibility broken down by topic.</p>
      </div>
    );
  } else if (error) {
    body = (
      <div className="av-strip">
        <AiQueryError error={error} retry={retry} />
      </div>
    );
  } else if (loading) {
    body = (
      <div
        className="o-tbl o-skeleton"
        aria-hidden
        style={cssVars({ "--cols": tracks })}
      >
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="o-row">
            <span className="o-cell">
              <span
                className="o-ghost"
                style={{ width: `${62 - index * 8}%` }}
              />
            </span>
            <span className="o-cell">
              <span className="o-ghost" style={{ width: "60%" }} />
            </span>
          </div>
        ))}
      </div>
    );
  } else if (!topics.length) {
    body = (
      <div className="o-msg o-msg-divider o-compact">
        <h3>
          {collecting ? "Collecting answers" : "No topics match this filter"}
        </h3>
        <p>
          {collecting
            ? "Topic metrics appear here as answers arrive."
            : "Choose more AI models to compare topics."}
        </p>
      </div>
    );
  } else {
    body = (
      <div
        className="o-tbl av-ttbl"
        role="table"
        aria-label="Visibility by topic"
        style={cssVars({ "--cols": tracks })}
      >
        <div className="o-thead" role="row">
          <Th>Topic</Th>
          <Th end>Prompts</Th>
          <Th help="Composite 0–100 score combining mention, position, and citation">
            Visibility score
          </Th>
          <Th end help="Your brand's share of tracked brand mentions">
            Share of voice
          </Th>
          {showDetail ? (
            <>
              <Th end>Mentioned</Th>
              <Th end>Cited</Th>
              <Th end help="Average mention position (1 = first)">
                Avg. pos.
              </Th>
            </>
          ) : null}
          {showSentiment ? <Th end>Sentiment</Th> : null}
        </div>
        <div className="o-tbody" role="rowgroup">
          {topics.map((topic) => (
            <TopicRow
              key={topic.topic}
              topic={topic}
              showDetail={showDetail}
              showSentiment={showSentiment}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <Panel className="o-results av-view" labelledBy="av-view-title">
      <header className="o-res-head">
        <h2 className="o-sr" id="av-view-title">
          Topics
        </h2>
        {views}
        <span className="o-grow" />
      </header>
      {runId && state.engines.length > 1 ? (
        <div className="av-toolbar">
          <EngineFilter
            label="Filter AI models"
            engines={state.engines}
            value={engines}
            onChange={setSelected}
          />
          <span className="av-toolbar-note">
            Non-branded prompts in the latest run, weakest score first
          </span>
        </div>
      ) : null}
      <div ref={boxRef}>{body}</div>
    </Panel>
  );
}

function Th({
  children,
  end = false,
  help,
}: {
  children: ReactNode;
  end?: boolean;
  help?: string;
}) {
  return (
    <span role="columnheader">
      <span
        className={end ? "o-th o-static o-num" : "o-th o-static"}
        title={help}
      >
        {children}
      </span>
    </span>
  );
}

function TopicRow({
  topic,
  showDetail,
  showSentiment,
}: {
  topic: AiTopicSummary;
  showDetail: boolean;
  showSentiment: boolean;
}) {
  const mentioned = pct(topic.ownMentions, topic.answers);
  const cited = pct(topic.ownCitations, topic.answers);
  const vis =
    topic.visibilityScore == null ? null : Math.round(topic.visibilityScore);
  return (
    <div className="o-row o-row-static" role="row">
      <i className="o-row-lens" aria-hidden />
      <span className="o-cell" role="cell">
        <span className="av-topic-name">{topic.topic}</span>
      </span>
      <span className="o-cell o-num" role="cell">
        {topic.promptCount}
      </span>
      <span className="o-cell" role="cell">
        {vis == null ? (
          <span className="o-nil">–</span>
        ) : (
          <span className="av-model-bar av-s-mention">
            <RateBar value={vis} />
            <b>{vis}</b>
          </span>
        )}
      </span>
      <span className="o-cell o-num" role="cell">
        {topic.shareOfVoice == null ? (
          <span className="o-nil">–</span>
        ) : (
          `${topic.shareOfVoice}%`
        )}
      </span>
      {showDetail ? (
        <>
          <span className="o-cell o-num" role="cell">
            {mentioned == null ? (
              <span className="o-nil">–</span>
            ) : (
              `${mentioned}%`
            )}
          </span>
          <span className="o-cell o-num" role="cell">
            {cited == null ? <span className="o-nil">–</span> : `${cited}%`}
          </span>
          <span className="o-cell o-num" role="cell">
            {topic.avgPosition == null ? (
              <span className="o-nil">–</span>
            ) : (
              topic.avgPosition.toFixed(1)
            )}
          </span>
        </>
      ) : null}
      {showSentiment ? (
        <span className="o-cell o-num" role="cell">
          {topic.sentimentScore == null ? (
            <span className="o-nil">–</span>
          ) : (
            <SentimentBadge
              sentiment={sentimentFromScore(topic.sentimentScore)}
              score={topic.sentimentScore}
              title={`${topic.positiveCount} pos / ${topic.neutralCount} neu / ${topic.negativeCount} neg`}
            />
          )}
        </span>
      ) : null}
    </div>
  );
}
