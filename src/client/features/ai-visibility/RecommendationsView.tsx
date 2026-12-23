import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  CheckIcon,
  LightbulbIcon,
  SparkleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Panel, Seg, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  generateAiVisibilityRecommendations,
  getAiVisibilityRecommendations,
  updateAiVisibilityRecommendationStatus,
} from "@/serverFunctions/ai-visibility";
import {
  AI_RECOMMENDATION_CATEGORY_LABELS,
  AI_RECOMMENDATION_PRIORITY_LABELS,
  type AiRecommendation,
  type AiRecommendationCategory,
  type AiRecommendationStatus,
} from "@/shared/ai-visibility-outreach";
import { safeHttpUrl } from "@/shared/safe-url";
import { AiQueryError, aiVisibilityKey } from "./shared";

type StatusFilter = AiRecommendationStatus | "all";
type CategoryFilter = AiRecommendationCategory | "all";

export function RecommendationsView({
  projectId,
  runId,
  collecting,
  views,
}: {
  projectId: string;
  runId: string | undefined;
  collecting: boolean;
  views: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("open");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  const query = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "recommendations"],
    queryFn: () =>
      getAiVisibilityRecommendations({ data: { projectId, limit: 100 } }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: [...aiVisibilityKey(projectId), "recommendations"],
    });

  const generate = useMutation({
    mutationFn: () =>
      generateAiVisibilityRecommendations({ data: { projectId, runId } }),
    onSuccess: (result) => {
      queryClient.setQueryData(
        [...aiVisibilityKey(projectId), "recommendations"],
        result,
      );
      setStatusFilter("open");
      toast.success("Recommendations generated");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const updateStatus = useMutation({
    mutationFn: (payload: { id: string; status: AiRecommendationStatus }) =>
      updateAiVisibilityRecommendationStatus({
        data: { projectId, ...payload },
      }),
    onSuccess: () => {
      void invalidate();
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const items = query.data?.items ?? [];
  const configured = query.data?.configured ?? false;
  const filtered = items.filter(
    (item) =>
      (statusFilter === "all" || item.status === statusFilter) &&
      (categoryFilter === "all" || item.category === categoryFilter),
  );

  let body: ReactNode;
  if (query.isError && !query.data) {
    body = (
      <div className="av-strip">
        <AiQueryError
          error={query.error}
          retry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  } else if (query.isPending) {
    body = (
      <div className="av-recs" aria-hidden>
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="av-rec-card o-skeleton">
            <span className="o-ghost" style={{ width: "45%" }} />
            <span className="o-ghost" style={{ width: "80%" }} />
          </div>
        ))}
      </div>
    );
  } else if (!runId && !items.length) {
    body = (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <LightbulbIcon aria-hidden />
        </span>
        <h3>No recommendations yet</h3>
        <p>Run your prompts first, then generate GEO/AEO recommendations.</p>
      </div>
    );
  } else if (!items.length) {
    body = (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <LightbulbIcon aria-hidden />
        </span>
        <h3>Generate action items from your latest run</h3>
        <p>
          Analyze weakest topics, competitor citation gaps, and sentiment
          signals to build a prioritized checklist.
        </p>
        <div className="o-actions">
          <button
            type="button"
            className="o-btn o-btn-primary o-sm"
            disabled={!configured || !runId || collecting || generate.isPending}
            onClick={() => generate.mutate()}
          >
            {generate.isPending ? (
              <Spinner size="xs" />
            ) : (
              <SparkleIcon aria-hidden />
            )}
            Generate recommendations
          </button>
        </div>
      </div>
    );
  } else if (!filtered.length) {
    body = (
      <div className="o-msg o-msg-divider o-compact">
        <h3>No recommendations match</h3>
        <p>Try another status or category filter.</p>
      </div>
    );
  } else {
    body = (
      <div className="av-recs">
        {filtered.map((item) => (
          <RecommendationCard
            key={item.id}
            item={item}
            pending={updateStatus.isPending}
            onStatus={(status) => updateStatus.mutate({ id: item.id, status })}
          />
        ))}
      </div>
    );
  }

  return (
    <Panel className="o-results av-view" labelledBy="av-view-title">
      <header className="o-res-head">
        <h2 className="o-sr" id="av-view-title">
          Recommendations
        </h2>
        {views}
        <span className="o-grow" />
        <button
          type="button"
          className="o-btn o-btn-primary o-sm"
          disabled={!configured || !runId || collecting || generate.isPending}
          title={
            configured
              ? "Generate 5–10 GEO/AEO recommendations from the latest run"
              : "Configure AI_SENTIMENT_* or OPENROUTER_API_KEY to generate recommendations"
          }
          onClick={() => generate.mutate()}
        >
          {generate.isPending ? (
            <Spinner size="xs" />
          ) : (
            <SparkleIcon aria-hidden />
          )}
          Generate recommendations
        </button>
      </header>
      {items.length > 0 ? (
        <div className="av-toolbar">
          <Seg
            label="Status"
            size="sm"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "open", label: "Open" },
              { value: "done", label: "Done" },
              { value: "dismissed", label: "Dismissed" },
              { value: "all", label: "All" },
            ]}
          />
          <Seg
            label="Category"
            size="sm"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: "all", label: "All" },
              { value: "outreach", label: "Outreach" },
              { value: "content", label: "Content" },
              { value: "sentiment", label: "Sentiment" },
              { value: "citation", label: "Citation" },
            ]}
          />
        </div>
      ) : null}
      {body}
    </Panel>
  );
}

function RecommendationCard({
  item,
  pending,
  onStatus,
}: {
  item: AiRecommendation;
  pending: boolean;
  onStatus: (status: AiRecommendationStatus) => void;
}) {
  const targetUrl = item.targetUrl ? safeHttpUrl(item.targetUrl) : null;
  return (
    <article className="av-rec-card" data-status={item.status}>
      <div className="av-rec-top">
        <span className="av-pill av-rec-priority" data-priority={item.priority}>
          {AI_RECOMMENDATION_PRIORITY_LABELS[item.priority]}
        </span>
        <span className="av-pill">
          {AI_RECOMMENDATION_CATEGORY_LABELS[item.category]}
        </span>
        {item.targetTopic ? (
          <span className="av-pill">{item.targetTopic}</span>
        ) : null}
        <span className="o-grow" />
        <div className="av-rec-actions">
          {item.status === "open" ? (
            <>
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={pending}
                onClick={() => onStatus("done")}
              >
                <CheckIcon aria-hidden />
                Done
              </button>
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm"
                disabled={pending}
                onClick={() => onStatus("dismissed")}
              >
                <XIcon aria-hidden />
                Dismiss
              </button>
            </>
          ) : (
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              disabled={pending}
              onClick={() => onStatus("open")}
            >
              <ArrowCounterClockwiseIcon aria-hidden />
              Reopen
            </button>
          )}
        </div>
      </div>
      <h3 className="av-rec-title">{item.title}</h3>
      <p className="av-rec-desc">{item.description}</p>
      {targetUrl ? (
        <a
          href={targetUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="av-contact-link"
        >
          {targetUrl.replace(/^https?:\/\/(www\.)?/, "")}
          <ArrowSquareOutIcon aria-hidden />
        </a>
      ) : null}
      {item.evidence.length > 0 ? (
        <ul className="av-rec-evidence">
          {item.evidence.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
