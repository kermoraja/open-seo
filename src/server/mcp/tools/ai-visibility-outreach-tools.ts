import type { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { AiVisibilityService } from "@/server/features/ai-visibility/services/AiVisibilityService";
import { AiVisibilityError } from "@/server/features/ai-visibility/services/aiVisibilityErrors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  enrichAiSourceSchema,
  generateAiRecommendationsSchema,
  listAiRecommendationsSchema,
  updateAiRecommendationStatusSchema,
  updateAiSourceOutreachSchema,
} from "@/types/schemas/ai-visibility-outreach";
import { analyzeAiSentimentSchema } from "@/types/schemas/ai-visibility";
import {
  aiSentimentBackfillOutput,
  aiToolOutput,
} from "./ai-visibility-output-schemas";
import {
  aiRecommendationOutput,
  aiRecommendationsOutput,
  aiSourceEnrichmentOutput,
} from "./ai-visibility-outreach-output-schemas";

function defineOutreachTool<
  Shape extends z.ZodRawShape & { projectId: z.ZodString },
  Output extends z.ZodType,
>(options: {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject<Shape>;
  output: Output;
  readOnly: boolean;
  openWorld?: boolean;
  search?: string;
  execute: (
    service: typeof AiVisibilityService,
    args: z.infer<z.ZodObject<Shape>> & { projectId: string },
    billing: BillingCustomerContext,
  ) => Promise<unknown>;
  summarize: (data: z.infer<Output>) => string;
}) {
  return {
    name: options.name,
    config: {
      title: options.title,
      description: options.description,
      inputSchema: options.input.shape,
      outputSchema: aiToolOutput(options.output),
      annotations: {
        readOnlyHint: options.readOnly,
        openWorldHint: options.openWorld ?? false,
        destructiveHint: false,
      },
    },
    handler: withMcpProjectAuth(
      async (
        args: z.infer<z.ZodObject<Shape>> & { projectId: string },
        context,
      ) => {
        const meta = buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/ai-visibility${options.search ?? ""}`,
        );
        try {
          const { AiVisibilityService: service } =
            await import("@/server/features/ai-visibility/services/AiVisibilityService");
          const data = options.output.parse(
            await options.execute(service, args, context.billing),
          );
          return mcpResponse({
            text: `${options.summarize(data)}\n${meta.url}\n${JSON.stringify({ status: "success", data })}`,
            meta,
            structuredContent: { status: "success" as const, data },
          });
        } catch (error) {
          if (!(error instanceof AiVisibilityError)) throw error;
          const recovery =
            "Check AI visibility configuration and retry once resolved.";
          return {
            ...mcpResponse({
              text: `${error.message} ${recovery}\n${meta.url}`,
              meta,
              structuredContent: {
                status: "error" as const,
                code: error.reason,
                message: error.message,
                recovery,
                ...(error.runId ? { runId: error.runId } : {}),
              },
            }),
            isError: true,
          };
        }
      },
    ),
  };
}

export const enrichAiVisibilitySourceTool = defineOutreachTool({
  name: "enrich_ai_visibility_source",
  title: "Enrich AI visibility source",
  description:
    "Fetch public contact details (author, email, contact page, LinkedIn/X links) and optional DataForSEO domain authority for a cited AI visibility source. Crawls safely through the SSRF guard and preserves existing outreach notes and status.",
  input: enrichAiSourceSchema,
  output: aiSourceEnrichmentOutput,
  readOnly: false,
  openWorld: true,
  search: "?tab=citations",
  execute: (s, a, b) => s.enrichSource(a, b),
  summarize: (d) =>
    `Enriched ${d.domain}: ${d.contactEmail ?? "no email found"}${d.domainRank != null ? `, rank ${d.domainRank}` : ""}.`,
});

export const updateAiVisibilitySourceOutreachTool = defineOutreachTool({
  name: "update_ai_visibility_source_outreach",
  title: "Update AI source outreach",
  description:
    "Update the outreach status (none, to_contact, contacted, listed, ignored) or notes for a cited AI visibility source domain without re-crawling it.",
  input: updateAiSourceOutreachSchema,
  output: aiSourceEnrichmentOutput,
  readOnly: false,
  search: "?tab=citations",
  execute: (s, a) => s.updateSourceOutreach(a),
  summarize: (d) =>
    `Updated ${d.domain} outreach status to ${d.outreachStatus}.`,
});

export const getAiVisibilityRecommendationsTool = defineOutreachTool({
  name: "get_ai_visibility_recommendations",
  title: "Get AI visibility recommendations",
  description:
    "List saved GEO/AEO recommendations for a project, optionally filtered by category or status.",
  input: listAiRecommendationsSchema,
  output: aiRecommendationsOutput,
  readOnly: true,
  search: "?tab=recommendations",
  execute: (s, a) => s.listRecommendations(a),
  summarize: (d) =>
    `${d.items.length} recommendation${d.items.length === 1 ? "" : "s"}${d.configured ? "" : " (LLM not configured for generation)"}.`,
});

export const generateAiVisibilityRecommendationsTool = defineOutreachTool({
  name: "generate_ai_visibility_recommendations",
  title: "Generate AI visibility recommendations",
  description:
    "Generate 5-10 evidence-backed GEO/AEO recommendations from the latest (or specified) AI visibility run using the configured OpenAI-compatible LLM. Replaces open recommendations while preserving done and dismissed items.",
  input: generateAiRecommendationsSchema,
  output: aiRecommendationsOutput,
  readOnly: false,
  openWorld: true,
  search: "?tab=recommendations",
  execute: (s, a) => s.generateRecommendations(a),
  summarize: (d) =>
    `Generated recommendations from run ${d.runId ?? "unknown"} (${d.items.length} total saved).`,
});

export const updateAiVisibilityRecommendationStatusTool = defineOutreachTool({
  name: "update_ai_visibility_recommendation_status",
  title: "Update recommendation status",
  description:
    "Mark a saved AI visibility GEO/AEO recommendation as open, done, or dismissed.",
  input: updateAiRecommendationStatusSchema,
  output: aiRecommendationOutput,
  readOnly: false,
  search: "?tab=recommendations",
  execute: (s, a) => s.updateRecommendationStatus(a),
  summarize: (d) =>
    `Updated recommendation "${d.title}" status to ${d.status}.`,
});

export const analyzeAiVisibilitySentimentTool = defineOutreachTool({
  name: "analyze_ai_visibility_sentiment",
  title: "Analyze AI visibility sentiment",
  description:
    "Run LLM-based brand sentiment classification on unanalyzed answers in the latest (or specified) AI visibility run, updating per-brand sentiment label, score (-100..100), and summary. New runs analyze sentiment automatically; use this to backfill older or partially analyzed runs. Requires an LLM configured for sentiment analysis. If remaining > 0, call again to continue.",
  input: analyzeAiSentimentSchema,
  output: aiSentimentBackfillOutput,
  readOnly: false,
  openWorld: true,
  execute: (s, a) => s.analyzeSentiment(a),
  summarize: (d) =>
    `Analyzed ${d.analyzed} observations for run ${d.runId} (${d.skipped} skipped, ${d.failed} failed, ${d.remaining} remaining).`,
});
