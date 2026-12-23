import { z } from "zod";
import { aiProjectSchema } from "./ai-visibility";

export const aiOutreachStatusSchema = z.enum([
  "none",
  "to_contact",
  "contacted",
  "listed",
  "ignored",
]);

export const enrichAiSourceSchema = aiProjectSchema.extend({
  domain: z.string().trim().min(1).max(255),
  url: z.string().trim().min(1).max(2000).optional(),
  includeAuthority: z.boolean().default(true),
});

export const updateAiSourceOutreachSchema = aiProjectSchema.extend({
  domain: z.string().trim().min(1).max(255),
  url: z.string().trim().min(1).max(2000).optional(),
  outreachStatus: aiOutreachStatusSchema.optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export const aiRecommendationCategorySchema = z.enum([
  "outreach",
  "content",
  "sentiment",
  "citation",
]);

export const aiRecommendationStatusSchema = z.enum([
  "open",
  "done",
  "dismissed",
]);

export const listAiRecommendationsSchema = aiProjectSchema.extend({
  category: aiRecommendationCategorySchema.optional(),
  status: aiRecommendationStatusSchema.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export const generateAiRecommendationsSchema = aiProjectSchema.extend({
  runId: z.string().uuid().optional(),
});

export const updateAiRecommendationStatusSchema = aiProjectSchema.extend({
  id: z.string().uuid(),
  status: aiRecommendationStatusSchema,
});

export type EnrichAiSourceInput = z.infer<typeof enrichAiSourceSchema>;
export type UpdateAiSourceOutreachInput = z.infer<
  typeof updateAiSourceOutreachSchema
>;
export type ListAiRecommendationsInput = z.infer<
  typeof listAiRecommendationsSchema
>;
export type GenerateAiRecommendationsInput = z.infer<
  typeof generateAiRecommendationsSchema
>;
export type UpdateAiRecommendationStatusInput = z.infer<
  typeof updateAiRecommendationStatusSchema
>;
