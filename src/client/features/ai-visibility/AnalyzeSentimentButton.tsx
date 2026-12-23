import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { analyzeAiVisibilitySentiment } from "@/serverFunctions/ai-visibility";
import type { AiObservationRow, AiRun } from "@/shared/ai-visibility";
import { aiVisibilityKey } from "./shared";

/** Backfill sentiment analysis for unanalyzed mentioned answers in a finished run. */
export function AnalyzeSentimentButton({
  projectId,
  run,
  rows,
  busy,
  configured,
}: {
  projectId: string;
  run: AiRun | null;
  rows: AiObservationRow[] | undefined;
  busy: boolean;
  configured: boolean;
}) {
  const queryClient = useQueryClient();
  const analyzeSentiment = useMutation({
    mutationFn: () =>
      analyzeAiVisibilitySentiment({
        data: { projectId, runId: run?.id, limit: 30 },
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({
        queryKey: aiVisibilityKey(projectId),
      });
      toast.success(
        `Analyzed ${result.analyzed} ${result.analyzed === 1 ? "answer" : "answers"}${result.remaining > 0 ? ` · ${result.remaining} remaining` : ""}`,
      );
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const hasUnanalyzed = Boolean(
    !busy &&
    run &&
    rows?.some(
      (row) =>
        row.answerStatus === "answered" &&
        row.brands.some((brand) => brand.mentioned && brand.sentiment == null),
    ),
  );
  if (!hasUnanalyzed) return null;

  return (
    <button
      type="button"
      className="o-btn o-btn-secondary"
      disabled={!configured || analyzeSentiment.isPending}
      title={
        configured
          ? "Analyze sentiment for unanalyzed answers in the latest run"
          : "Configure AI_SENTIMENT_* or OPENROUTER_API_KEY to analyze sentiment"
      }
      onClick={() => analyzeSentiment.mutate()}
    >
      {analyzeSentiment.isPending ? "Analyzing…" : "Analyze sentiment"}
    </button>
  );
}
