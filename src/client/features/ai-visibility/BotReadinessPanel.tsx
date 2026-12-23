import { useMutation } from "@tanstack/react-query";
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  MinusCircleIcon,
  ProhibitIcon,
  RobotIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { cssVars, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { checkAiReadiness } from "@/serverFunctions/ai-visibility";
import {
  AI_BOT_CATEGORY_LABELS,
  type AiReadinessAudit,
  type AiReadinessFileStatus,
} from "@/shared/ai-bots";
import { aiDate } from "./dates";

function formatBytes(bytes: number | null): string {
  if (bytes == null) return "–";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function BotReadinessPanel({
  projectId,
  audit,
  onAudit,
}: {
  projectId: string;
  audit: AiReadinessAudit | null;
  onAudit: (next: AiReadinessAudit) => void;
}) {
  const check = useMutation({
    mutationFn: () => checkAiReadiness({ data: { projectId } }),
    onSuccess: (result) => {
      onAudit(result);
      toast.success("AI readiness check complete");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  if (!audit) {
    return (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <RobotIcon aria-hidden />
        </span>
        <h3>Check robots.txt and llms.txt</h3>
        <p>
          Inspect whether major AI crawlers can access your site and whether
          <code>/llms.txt</code> or <code>/llms-full.txt</code> are published.
        </p>
        <div className="o-actions">
          <button
            type="button"
            className="o-btn o-btn-primary o-sm"
            disabled={check.isPending}
            onClick={() => check.mutate()}
          >
            {check.isPending ? (
              <Spinner size="xs" />
            ) : (
              <ArrowClockwiseIcon aria-hidden />
            )}
            Check now
          </button>
        </div>
      </div>
    );
  }

  const allowedCount = audit.botRules.filter(
    (r) => r.status === "allowed",
  ).length;
  const blockedCount = audit.botRules.filter(
    (r) => r.status === "blocked",
  ).length;

  return (
    <div className="av-bot-section">
      <div className="av-bot-section-head">
        <div>
          <h3 className="o-sub-title">
            AI Readiness for {audit.domain}
            <span className="o-hint">Checked {aiDate(audit.checkedAt)}</span>
          </h3>
          <p className="av-bot-meta">
            {blockedCount} blocked · {allowedCount} explicitly allowed ·{" "}
            {audit.botRules.length - allowedCount - blockedCount} no explicit
            rule
          </p>
        </div>
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          disabled={check.isPending}
          onClick={() => check.mutate()}
        >
          {check.isPending ? (
            <Spinner size="xs" />
          ) : (
            <ArrowClockwiseIcon aria-hidden />
          )}
          Check now
        </button>
      </div>

      <div className="av-readiness-files">
        <ReadinessFileCard label="/robots.txt" file={audit.robotsTxt} />
        <ReadinessFileCard label="/llms.txt" file={audit.llmsTxt} />
        <ReadinessFileCard label="/llms-full.txt" file={audit.llmsFullTxt} />
      </div>

      <div
        className="o-tbl av-bot-tbl"
        role="table"
        aria-label="AI bot rules in robots.txt"
        style={cssVars({
          "--cols": "minmax(150px, 1.4fr) 120px 104px 100px 110px",
        })}
      >
        <div className="o-thead" role="row">
          <div className="o-th" role="columnheader">
            Bot
          </div>
          <div className="o-th" role="columnheader">
            Operator
          </div>
          <div className="o-th" role="columnheader">
            Category
          </div>
          <div className="o-th" role="columnheader">
            Matched rule
          </div>
          <div className="o-th o-end" role="columnheader">
            Status
          </div>
        </div>
        <div className="o-tbody" role="rowgroup">
          {audit.botRules.map((rule) => (
            <div className="o-row" role="row" key={rule.botName}>
              <div className="o-cell" role="cell">
                <strong>{rule.botName}</strong>
              </div>
              <div className="o-cell av-bot-dim" role="cell">
                {rule.operator}
              </div>
              <div className="o-cell" role="cell">
                <span className="av-pill av-bot-cat" data-cat={rule.category}>
                  {AI_BOT_CATEGORY_LABELS[rule.category]}
                </span>
              </div>
              <div className="o-cell av-bot-dim" role="cell">
                {rule.matchedAgent ? (
                  <code>User-agent: {rule.matchedAgent}</code>
                ) : (
                  "–"
                )}
              </div>
              <div className="o-cell o-end" role="cell">
                <span className="av-pill av-bot-rule" data-status={rule.status}>
                  {rule.status === "allowed" ? (
                    <>
                      <CheckCircleIcon aria-hidden /> Allowed
                    </>
                  ) : rule.status === "blocked" ? (
                    <>
                      <ProhibitIcon aria-hidden /> Blocked
                    </>
                  ) : (
                    <>
                      <MinusCircleIcon aria-hidden /> No rule
                    </>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ReadinessFileCard({
  label,
  file,
}: {
  label: string;
  file: AiReadinessFileStatus;
}) {
  return (
    <article className="av-kpi-card av-file-card">
      <div className="av-file-top">
        <code className="av-file-name">{label}</code>
        <span
          className="av-pill av-bot-rule"
          data-status={file.exists ? "allowed" : "no_rule"}
        >
          {file.exists ? "Found" : "Missing"}
        </span>
      </div>
      <div className="av-file-meta">
        <span>HTTP {file.statusCode ?? "–"}</span>
        <span>·</span>
        <span>{formatBytes(file.sizeBytes)}</span>
      </div>
      {file.note ? <p className="av-bot-meta">{file.note}</p> : null}
      {file.preview ? (
        <details className="av-file-preview">
          <summary>Preview</summary>
          <pre className="av-code-pre">{file.preview}</pre>
        </details>
      ) : null}
    </article>
  );
}
