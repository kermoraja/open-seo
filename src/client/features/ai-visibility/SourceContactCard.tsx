import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowSquareOutIcon,
  EnvelopeIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { CopyButton, Seg, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  enrichAiVisibilitySource,
  updateAiVisibilitySourceOutreach,
} from "@/serverFunctions/ai-visibility";
import type { AiSourceRow } from "@/shared/ai-visibility";
import {
  AI_OUTREACH_STATUS_LABELS,
  type AiOutreachStatus,
} from "@/shared/ai-visibility-outreach";
import { safeHttpUrl } from "@/shared/safe-url";
import { aiVisibilityKey } from "./shared";

const STATUS_OPTIONS: { value: AiOutreachStatus; label: string }[] = [
  { value: "none", label: AI_OUTREACH_STATUS_LABELS.none },
  { value: "to_contact", label: AI_OUTREACH_STATUS_LABELS.to_contact },
  { value: "contacted", label: AI_OUTREACH_STATUS_LABELS.contacted },
  { value: "listed", label: AI_OUTREACH_STATUS_LABELS.listed },
  { value: "ignored", label: AI_OUTREACH_STATUS_LABELS.ignored },
];

export function SourceContactCard({
  projectId,
  row,
}: {
  projectId: string;
  row: AiSourceRow;
}) {
  const queryClient = useQueryClient();
  const enrichment = row.enrichment ?? null;
  const [notes, setNotes] = useState(enrichment?.notes ?? "");
  useEffect(() => {
    setNotes(enrichment?.notes ?? "");
  }, [enrichment?.notes, row.key]);

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: [...aiVisibilityKey(projectId), "sources"],
    });

  const enrich = useMutation({
    mutationFn: () =>
      enrichAiVisibilitySource({
        data: {
          projectId,
          domain: row.domain,
          url: row.url ?? undefined,
          includeAuthority: true,
        },
      }),
    onSuccess: (next) => {
      void invalidate();
      toast.success(
        next.contactEmail
          ? `Found contact for ${row.domain}`
          : `Checked ${row.domain}`,
      );
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const updateOutreach = useMutation({
    mutationFn: (payload: {
      outreachStatus?: AiOutreachStatus;
      notes?: string | null;
    }) =>
      updateAiVisibilitySourceOutreach({
        data: {
          projectId,
          domain: row.domain,
          url: row.url ?? undefined,
          ...payload,
        },
      }),
    onSuccess: () => {
      void invalidate();
      toast.success("Outreach updated");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const savedNotes = enrichment?.notes ?? "";
  const notesDirty = notes !== savedNotes;
  const safeContactUrl = enrichment?.contactUrl
    ? safeHttpUrl(enrichment.contactUrl)
    : null;
  const hasContactInfo = Boolean(
    enrichment?.authorName ||
    enrichment?.contactEmail ||
    safeContactUrl ||
    enrichment?.socialLinks.length ||
    enrichment?.domainRank != null,
  );

  return (
    <div
      className="av-contact-card"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="av-contact-bar">
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          disabled={enrich.isPending}
          onClick={() => enrich.mutate()}
        >
          {enrich.isPending ? (
            <Spinner size="xs" />
          ) : (
            <MagnifyingGlassIcon aria-hidden />
          )}
          {enrichment?.enrichedAt ? "Refresh contact" : "Find contact"}
        </button>
        <Seg
          label={`Outreach status for ${row.domain}`}
          size="sm"
          value={enrichment?.outreachStatus ?? "none"}
          onChange={(outreachStatus) =>
            updateOutreach.mutate({ outreachStatus })
          }
          options={STATUS_OPTIONS}
        />
      </div>

      {hasContactInfo ? (
        <dl className="av-contact-grid">
          {enrichment?.authorName ? (
            <div>
              <dt>Author</dt>
              <dd>{enrichment.authorName}</dd>
            </div>
          ) : null}
          {enrichment?.contactEmail ? (
            <div>
              <dt>Email</dt>
              <dd className="av-contact-email">
                <a href={`mailto:${enrichment.contactEmail}`}>
                  <EnvelopeIcon aria-hidden />
                  {enrichment.contactEmail}
                </a>
                <CopyButton
                  value={enrichment.contactEmail}
                  ariaLabel={`Copy ${enrichment.contactEmail}`}
                  iconOnly
                  variant="quiet"
                  size="sm"
                />
              </dd>
            </div>
          ) : null}
          {safeContactUrl ? (
            <div>
              <dt>Contact page</dt>
              <dd>
                <a
                  href={safeContactUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="av-contact-link"
                >
                  Open page
                  <ArrowSquareOutIcon aria-hidden />
                </a>
              </dd>
            </div>
          ) : null}
          {enrichment?.socialLinks.length ? (
            <div>
              <dt>Social</dt>
              <dd className="av-contact-socials">
                {enrichment.socialLinks.map((social) => {
                  const href = safeHttpUrl(social.url);
                  if (!href) return null;
                  return (
                    <a
                      key={href}
                      href={href}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="av-contact-link"
                    >
                      {social.platform === "linkedin" ? "LinkedIn" : "X"}
                      <ArrowSquareOutIcon aria-hidden />
                    </a>
                  );
                })}
              </dd>
            </div>
          ) : null}
          {enrichment?.domainRank != null ? (
            <div>
              <dt>Authority</dt>
              <dd>
                DR {enrichment.domainRank}
                {enrichment.referringDomains != null
                  ? ` · ${enrichment.referringDomains.toLocaleString()} ref. domains`
                  : ""}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : enrichment?.enrichedAt ? (
        <p className="av-contact-empty">
          No public contact details were found on {row.domain}.
        </p>
      ) : null}

      <div className="av-contact-notes">
        <textarea
          rows={2}
          maxLength={2000}
          value={notes}
          placeholder="Outreach notes (pitch angle, last reply, listing requirements)…"
          aria-label={`Notes for ${row.domain}`}
          onChange={(event) => setNotes(event.target.value)}
        />
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          disabled={!notesDirty || updateOutreach.isPending}
          onClick={() => updateOutreach.mutate({ notes: notes.trim() || null })}
        >
          Save notes
        </button>
      </div>
    </div>
  );
}
