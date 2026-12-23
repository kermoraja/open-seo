export type AiSentiment = "positive" | "neutral" | "negative";

export interface AiSentimentBackfillResult {
  runId: string;
  analyzed: number;
  skipped: number;
  failed: number;
  remaining: number;
}

export interface AiTopicSummary {
  topic: string;
  promptCount: number;
  answers: number;
  ownMentions: number;
  ownCitations: number;
  shareOfVoice: number | null;
  avgPosition: number | null;
  visibilityScore: number | null;
  sentimentScore: number | null;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
}

export interface AiSentimentSummary {
  currentScore: number | null;
  positive: number;
  neutral: number;
  negative: number;
  analyzed: number;
}

export interface AiTrendBrandShare {
  domain: string;
  name: string;
  own: boolean;
  latestShare: number | null;
  series: {
    runId: string;
    createdAt: string;
    share: number | null;
    mentions: number;
  }[];
}
