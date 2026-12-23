import {
  CaretDownIcon,
  ClockCounterClockwiseIcon,
} from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import type { AiRun } from "@/shared/ai-visibility";
import { aiDate } from "./dates";
import { isRunPending } from "./shared";

export function resolveTrackingRuns(
  recentRuns: AiRun[],
  startedRun: AiRun | null,
  pickedRunId: string | null,
) {
  const availableRuns =
    startedRun && !recentRuns.some((run) => run.id === startedRun.id)
      ? [startedRun, ...recentRuns]
      : recentRuns;
  const currentRun =
    (pickedRunId
      ? availableRuns.find((run) => run.id === pickedRunId)
      : null) ??
    availableRuns[0] ??
    null;
  const activeRun = availableRuns.find(isRunPending) ?? null;
  return { availableRuns, currentRun, activeRun };
}

const TRIGGER_LABELS: Record<AiRun["trigger"], string> = {
  baseline: "Baseline",
  scheduled: "Scheduled",
  manual: "Manual",
};

const STATUS_LABELS: Record<AiRun["status"], string> = {
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  partial: "Partial",
  failed: "Failed",
};

/** Compact header dropdown for switching between the latest and past runs. */
export function RunPicker({
  runs,
  selectedRunId,
  onSelect,
}: {
  runs: AiRun[];
  selectedRunId: string;
  onSelect: (runId: string) => void;
}) {
  if (!runs.length) return null;
  const activeIndex = Math.max(
    0,
    runs.findIndex((run) => run.id === selectedRunId),
  );
  const active = runs[activeIndex] ?? runs[0];
  const isLatest = activeIndex === 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Select tracking run"
        render={
          <button
            type="button"
            className="o-btn o-btn-secondary av-run-picker"
          />
        }
      >
        <ClockCounterClockwiseIcon aria-hidden />
        <span className="av-run-date">{aiDate(active.createdAt)}</span>
        {isLatest ? <span className="av-pill av-pill-you">Latest</span> : null}
        <CaretDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-72 p-1.5">
        <DropdownMenuRadioGroup
          value={selectedRunId}
          onValueChange={(value) => {
            if (typeof value === "string") onSelect(value);
          }}
        >
          {runs.map((run, index) => (
            <DropdownMenuRadioItem
              key={run.id}
              value={run.id}
              className="av-run-option"
            >
              <div className="av-run-option-main">
                <span className="av-run-option-top">
                  <strong>{aiDate(run.createdAt)}</strong>
                  {index === 0 ? (
                    <span className="av-pill av-pill-you">Latest</span>
                  ) : null}
                </span>
                <span className="av-run-option-meta">
                  {TRIGGER_LABELS[run.trigger]} · {STATUS_LABELS[run.status]} ·{" "}
                  {run.completed}/{run.expected} answers
                </span>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
