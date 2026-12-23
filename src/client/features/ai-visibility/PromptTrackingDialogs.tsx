import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ProjectMarket } from "@/client/features/projects/types";
import type { AiPrompt, AiRun, AiTrackerState } from "@/shared/ai-visibility";
import type { AiTrackerPatch } from "@/types/schemas/ai-visibility";
import { TrackerEditor, TrackerEditorMode } from "./TrackerEditor";
import { TrackingCostReview } from "./TrackingCostReview";
import { PromptEditor, TrackerPatchReview } from "./TrackerPatchReview";
import { aiVisibilityKey } from "./shared";

export function PromptTrackingDialogs({
  projectId,
  state,
  defaultMarket,
  editorMode,
  managingTracking,
  costMode,
  editingPrompt,
  change,
  schedule,
  reducePending,
  onSetEditorMode,
  onSetManagingTracking,
  onSetCostMode,
  onSetEditingPrompt,
  onSetChange,
  onSetSelectedRun,
  onSaved,
  onReduce,
}: {
  projectId: string;
  state: AiTrackerState;
  defaultMarket: ProjectMarket;
  editorMode: TrackerEditorMode | null;
  managingTracking: boolean;
  costMode: "check" | "schedule" | null;
  editingPrompt: AiPrompt | null;
  change: AiTrackerPatch | null;
  schedule: ReactNode;
  reducePending: boolean;
  onSetEditorMode: (mode: TrackerEditorMode | null) => void;
  onSetManagingTracking: (open: boolean) => void;
  onSetCostMode: (mode: "check" | "schedule" | null) => void;
  onSetEditingPrompt: (prompt: AiPrompt | null) => void;
  onSetChange: (patch: AiTrackerPatch | null) => void;
  onSetSelectedRun: (run: AiRun | null) => void;
  onSaved: (next: AiTrackerState, run?: AiRun, closeEditor?: boolean) => void;
  onReduce: (patch: AiTrackerPatch) => void;
}) {
  const queryClient = useQueryClient();
  const tracker = state.tracker;
  return (
    <>
      {editorMode && (
        <TrackerEditor
          projectId={projectId}
          state={state}
          defaultMarket={defaultMarket}
          mode={editorMode}
          open={!managingTracking}
          schedule={schedule}
          onManageTracking={() => onSetManagingTracking(true)}
          onClose={() => onSetEditorMode(null)}
          onSaved={onSaved}
        />
      )}
      {managingTracking && (
        <TrackerEditor
          projectId={projectId}
          state={state}
          defaultMarket={defaultMarket}
          mode={TrackerEditorMode.Settings}
          schedule={schedule}
          onClose={() => onSetManagingTracking(false)}
          onSaved={(next, run) => {
            onSaved(next, run, false);
            onSetManagingTracking(false);
          }}
        />
      )}
      {costMode && tracker && (
        <TrackingCostReview
          projectId={projectId}
          tracker={tracker}
          mode={costMode}
          onClose={() => onSetCostMode(null)}
          onStarted={(run) => {
            onSetCostMode(null);
            onSetSelectedRun(run);
            void queryClient.invalidateQueries({
              queryKey: aiVisibilityKey(projectId),
            });
            toast.success(
              run
                ? "Run started"
                : tracker.enabled
                  ? "Tracking schedule saved"
                  : "Tracking scheduled",
            );
          }}
        />
      )}
      {editingPrompt && (
        <PromptEditor
          prompt={editingPrompt}
          state={state}
          pending={reducePending}
          onClose={() => onSetEditingPrompt(null)}
          onReview={(patch) => {
            onSetEditingPrompt(null);
            onSetChange(patch);
          }}
          onMove={onReduce}
        />
      )}
      {change && (
        <TrackerPatchReview
          projectId={projectId}
          state={state}
          patch={change}
          onClose={() => onSetChange(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
