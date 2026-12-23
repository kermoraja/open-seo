export type AiOutreachStatus =
  | "none"
  | "to_contact"
  | "contacted"
  | "listed"
  | "ignored";

export const AI_OUTREACH_STATUS_LABELS: Record<AiOutreachStatus, string> = {
  none: "None",
  to_contact: "To contact",
  contacted: "Contacted",
  listed: "Listed",
  ignored: "Ignored",
};

export interface AiSocialLink {
  platform: "linkedin" | "x";
  url: string;
}

export interface AiSourceEnrichment {
  id: string;
  projectId: string;
  domain: string;
  url: string | null;
  domainRank: number | null;
  referringDomains: number | null;
  authorName: string | null;
  contactEmail: string | null;
  contactUrl: string | null;
  socialLinks: AiSocialLink[];
  notes: string | null;
  outreachStatus: AiOutreachStatus;
  enrichedAt: string | null;
  updatedAt: string;
}

export type AiRecommendationCategory =
  | "outreach"
  | "content"
  | "sentiment"
  | "citation";

export const AI_RECOMMENDATION_CATEGORY_LABELS: Record<
  AiRecommendationCategory,
  string
> = {
  outreach: "Outreach",
  content: "Content",
  sentiment: "Sentiment",
  citation: "Citation",
};

export type AiRecommendationPriority = "high" | "medium" | "low";

export const AI_RECOMMENDATION_PRIORITY_LABELS: Record<
  AiRecommendationPriority,
  string
> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export type AiRecommendationStatus = "open" | "done" | "dismissed";

export interface AiRecommendation {
  id: string;
  projectId: string;
  runId: string | null;
  category: AiRecommendationCategory;
  priority: AiRecommendationPriority;
  title: string;
  description: string;
  targetTopic: string | null;
  targetUrl: string | null;
  evidence: string[];
  status: AiRecommendationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AiRecommendationsResult {
  runId: string | null;
  items: AiRecommendation[];
  configured: boolean;
}
