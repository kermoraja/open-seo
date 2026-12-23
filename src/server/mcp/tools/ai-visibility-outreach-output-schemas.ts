import { z } from "zod";

const text = z.string();
const nullableText = text.nullable();

export const aiSourceEnrichmentOutput = z.looseObject({
  id: text,
  projectId: text,
  domain: text,
  url: nullableText,
  domainRank: z.number().int().nullable(),
  referringDomains: z.number().int().nullable(),
  authorName: nullableText,
  contactEmail: nullableText,
  contactUrl: nullableText,
  socialLinks: z.array(
    z.looseObject({
      platform: z.enum(["linkedin", "x"]),
      url: text,
    }),
  ),
  notes: nullableText,
  outreachStatus: z.enum([
    "none",
    "to_contact",
    "contacted",
    "listed",
    "ignored",
  ]),
  enrichedAt: nullableText,
  updatedAt: text,
});

export const aiRecommendationOutput = z.looseObject({
  id: text,
  projectId: text,
  runId: nullableText,
  category: z.enum(["outreach", "content", "sentiment", "citation"]),
  priority: z.enum(["high", "medium", "low"]),
  title: text,
  description: text,
  targetTopic: nullableText,
  targetUrl: nullableText,
  evidence: z.array(text),
  status: z.enum(["open", "done", "dismissed"]),
  createdAt: text,
  updatedAt: text,
});

export const aiRecommendationsOutput = z.looseObject({
  runId: nullableText,
  items: z.array(aiRecommendationOutput),
  configured: z.boolean(),
});
