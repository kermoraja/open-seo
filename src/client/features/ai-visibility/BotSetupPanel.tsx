import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { CopyButton, Seg, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  createAiBotKey,
  listAiBotKeys,
  revokeAiBotKey,
} from "@/serverFunctions/ai-visibility";
import type { AiBotCreatedKey } from "@/shared/ai-bots";
import { getBotSnippet, type BotSnippetKind } from "./botSnippets";
import { aiDate } from "./dates";
import { aiVisibilityKey } from "./shared";

export function BotSetupPanel({
  projectId,
  ingestUrl,
}: {
  projectId: string;
  ingestUrl: string;
}) {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState("");
  const [revealedKey, setRevealedKey] = useState<AiBotCreatedKey | null>(null);
  const [snippetKind, setSnippetKind] = useState<BotSnippetKind>("cloudflare");

  const keysQuery = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "botKeys"],
    queryFn: () => listAiBotKeys({ data: { projectId } }),
  });

  const createKey = useMutation({
    mutationFn: (keyLabel: string) =>
      createAiBotKey({ data: { projectId, label: keyLabel } }),
    onSuccess: (created) => {
      setRevealedKey(created);
      setLabel("");
      void queryClient.invalidateQueries({
        queryKey: [...aiVisibilityKey(projectId), "botKeys"],
      });
      toast.success("Bot API key created");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const revokeKey = useMutation({
    mutationFn: (keyId: string) =>
      revokeAiBotKey({ data: { projectId, keyId } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...aiVisibilityKey(projectId), "botKeys"],
      });
      toast.success("Bot API key revoked");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const snippet = getBotSnippet(
    snippetKind,
    ingestUrl,
    revealedKey?.apiKey ?? "",
  );
  const keys = keysQuery.data ?? [];

  return (
    <div className="av-bot-section">
      <div className="av-setup-block">
        <div className="av-bot-section-head">
          <div>
            <h3 className="o-sub-title">Ingest API keys</h3>
            <p className="av-bot-meta">
              Send crawler logs or referrals to <code>POST {ingestUrl}</code>{" "}
              with header <code>X-Bot-Key</code>.
            </p>
          </div>
        </div>

        <form
          className="av-key-form"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = label.trim() || "Production";
            createKey.mutate(trimmed);
          }}
        >
          <input
            type="text"
            className="o-field av-key-input"
            placeholder="Key label (e.g. Cloudflare Worker, VPS Nginx)"
            maxLength={80}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
          <button
            type="submit"
            className="o-btn o-btn-primary o-sm"
            disabled={createKey.isPending}
          >
            {createKey.isPending ? (
              <Spinner size="xs" />
            ) : (
              <PlusIcon aria-hidden />
            )}
            Create key
          </button>
        </form>

        {revealedKey ? (
          <div className="av-key-reveal" role="status">
            <div className="av-key-reveal-head">
              <KeyIcon aria-hidden />
              <strong>
                Copy your new key for &ldquo;{revealedKey.label}&rdquo; now — it
                won&rsquo;t be shown again.
              </strong>
            </div>
            <div className="av-key-reveal-row">
              <code>{revealedKey.apiKey}</code>
              <CopyButton value={revealedKey.apiKey} label="Copy key" />
            </div>
          </div>
        ) : null}

        {keys.length > 0 ? (
          <div className="av-key-list">
            {keys.map((key) => (
              <div
                key={key.id}
                className="av-key-item"
                data-revoked={key.revokedAt ? "" : undefined}
              >
                <div className="av-key-item-main">
                  <strong>{key.label}</strong>
                  <span className="av-bot-meta">
                    <code>{key.keyPrefix}…</code> · Created{" "}
                    {aiDate(key.createdAt)}
                    {key.revokedAt ? ` · Revoked ${aiDate(key.revokedAt)}` : ""}
                  </span>
                </div>
                {!key.revokedAt ? (
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm"
                    disabled={revokeKey.isPending}
                    onClick={() => revokeKey.mutate(key.id)}
                  >
                    <TrashIcon aria-hidden />
                    Revoke
                  </button>
                ) : (
                  <span className="av-pill">Revoked</span>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="av-setup-block">
        <div className="av-bot-section-head">
          <div>
            <h3 className="o-sub-title">Integration snippets</h3>
            <p className="av-bot-meta">
              Pick your stack and paste the snippet.{" "}
              {revealedKey
                ? "Your newly created key is pre-filled below."
                : "Create a key above or replace YOUR_BOT_API_KEY."}
            </p>
          </div>
          <CopyButton value={snippet} label="Copy snippet" />
        </div>
        <Seg
          label="Snippet type"
          size="sm"
          value={snippetKind}
          onChange={setSnippetKind}
          options={[
            { value: "cloudflare", label: "Cloudflare Worker" },
            { value: "vps", label: "VPS Nginx / Caddy" },
            { value: "beacon", label: "JS Referral Beacon" },
          ]}
        />
        <pre className="av-code-pre av-snippet-pre">{snippet}</pre>
      </div>
    </div>
  );
}
