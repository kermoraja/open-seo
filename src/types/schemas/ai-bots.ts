import { z } from "zod";
import { aiProjectSchema } from "./ai-visibility";

export const aiBotDaysSchema = z
  .union([z.literal(7), z.literal(30), z.literal(90)])
  .default(30)
  .describe("Time window in days: 7, 30, or 90. Defaults to 30.");

export const getAiBotAnalyticsSchema = aiProjectSchema.extend({
  days: aiBotDaysSchema,
  runId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Optional AI visibility run ID to compare crawled pages against cited pages. Defaults to the latest run.",
    ),
});

export const createAiBotKeySchema = aiProjectSchema.extend({
  label: z.string().trim().min(1).max(80),
});

export const revokeAiBotKeySchema = aiProjectSchema.extend({
  keyId: z.string().uuid(),
});

export const checkAiReadinessSchema = aiProjectSchema;

export const aiBotIngestEventSchema = z.object({
  path: z.string().trim().min(1).max(2048),
  status: z.number().int().min(100).max(599).optional().default(200),
  userAgent: z.string().max(1024).optional(),
  user_agent: z.string().max(1024).optional(),
  referrer: z.string().max(2048).optional(),
  referer: z.string().max(2048).optional(),
  timestamp: z.string().max(64).optional(),
  occurredAt: z.string().max(64).optional(),
});

export const aiBotIngestPayloadSchema = z
  .union([
    z.object({
      events: z.array(aiBotIngestEventSchema).min(1).max(100),
    }),
    z.array(aiBotIngestEventSchema).min(1).max(100),
    aiBotIngestEventSchema,
  ])
  .transform((payload) => {
    if (Array.isArray(payload)) return payload;
    if ("events" in payload) return payload.events;
    return [payload];
  });

export type GetAiBotAnalyticsInput = z.infer<typeof getAiBotAnalyticsSchema>;
export type CreateAiBotKeyInput = z.infer<typeof createAiBotKeySchema>;
export type RevokeAiBotKeyInput = z.infer<typeof revokeAiBotKeySchema>;
