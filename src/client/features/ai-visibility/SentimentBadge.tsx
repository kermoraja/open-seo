import type { AiSentiment } from "@/shared/ai-visibility";

const LABELS: Record<AiSentiment, string> = {
  positive: "Positive",
  neutral: "Neutral",
  negative: "Negative",
};

export function sentimentFromScore(score: number): AiSentiment {
  if (score >= 15) return "positive";
  if (score <= -15) return "negative";
  return "neutral";
}

function formatScore(score: number) {
  const rounded = Math.round(score);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

/** Compact sentiment pill with optional numeric score (-100..100). */
export function SentimentBadge({
  sentiment,
  score,
  title,
}: {
  sentiment: AiSentiment;
  score?: number | null;
  title?: string;
}) {
  return (
    <span
      className="av-pill av-sent"
      data-sentiment={sentiment}
      title={title ?? LABELS[sentiment]}
    >
      {LABELS[sentiment]}
      {score != null ? (
        <b className="av-sent-score">{formatScore(score)}</b>
      ) : null}
    </span>
  );
}
