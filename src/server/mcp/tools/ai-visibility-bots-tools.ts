import type { z } from "zod";
import type { AiVisibilityService } from "@/server/features/ai-visibility/services/AiVisibilityService";
import { AiVisibilityError } from "@/server/features/ai-visibility/services/aiVisibilityErrors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  checkAiReadinessSchema,
  getAiBotAnalyticsSchema,
} from "@/types/schemas/ai-bots";
import { aiToolOutput } from "./ai-visibility-output-schemas";
import {
  aiBotAnalyticsOutput,
  aiReadinessAuditOutput,
} from "./ai-visibility-bots-output-schemas";

function recoveryFor(error: AiVisibilityError) {
  if (error.reason === "DOMAIN_REQUIRED" || error.reason === "INVALID_DOMAIN") {
    return "Set a valid website domain with save_project_website_setup or in the project's settings, then retry.";
  }
  return "Check AI visibility configuration and retry once resolved.";
}

function defineBotTool<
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
  execute: (
    service: typeof AiVisibilityService,
    args: z.infer<z.ZodObject<Shape>> & { projectId: string },
    baseUrl: string,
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
          `/p/${args.projectId}/ai-visibility?tab=bots`,
        );
        try {
          const { AiVisibilityService: service } =
            await import("@/server/features/ai-visibility/services/AiVisibilityService");
          const data = options.output.parse(
            await options.execute(service, args, context.baseUrl),
          );
          return mcpResponse({
            text: `${options.summarize(data)}\n${meta.url}\n${JSON.stringify({ status: "success", data })}`,
            meta,
            structuredContent: { status: "success" as const, data },
          });
        } catch (error) {
          if (!(error instanceof AiVisibilityError)) throw error;
          const recovery = recoveryFor(error);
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

function summarizeBotAnalytics(d: z.infer<typeof aiBotAnalyticsOutput>) {
  const { summary } = d;
  if (summary.totalBotHits === 0 && summary.referralHits === 0) {
    return `No AI bot or referral hits recorded in the last ${d.days} days (${d.startDay} to ${d.endDay}). Ingest tracking has not recorded hits yet.`;
  }
  const crawledAndCited = d.crawledVsCited.filter(
    (row) => row.status === "crawled_and_cited",
  ).length;
  const crawledNotCited = d.crawledVsCited.filter(
    (row) => row.status === "crawled_not_cited",
  ).length;
  const citedNotCrawled = d.crawledVsCited.filter(
    (row) => row.status === "cited_not_crawled",
  ).length;
  return `Last ${d.days} days (${d.startDay} to ${d.endDay}): ${summary.totalBotHits} bot hits (${summary.searchFetchHits} search/fetch, ${summary.trainingHits} training), ${summary.referralHits} AI referrals, ${summary.errorHits} error hits. Crawled vs cited: ${crawledAndCited} both, ${crawledNotCited} crawled not cited, ${citedNotCrawled} cited not crawled.`;
}

function summarizeAiReadiness(d: z.infer<typeof aiReadinessAuditOutput>) {
  const files = [
    `robots.txt ${d.robotsTxt.exists ? "found" : "missing"}`,
    `llms.txt ${d.llmsTxt.exists ? "found" : "missing"}`,
    `llms-full.txt ${d.llmsFullTxt.exists ? "found" : "missing"}`,
  ].join(", ");
  const blocked = d.botRules.filter((rule) => rule.status === "blocked");
  if (blocked.length === 0) {
    return `${d.domain}: ${files}. No AI crawlers blocked across ${d.botRules.length} checked bots.`;
  }
  const searchBlocked = blocked
    .filter((rule) => rule.category !== "training")
    .map((rule) => rule.botName);
  const trainingBlocked = blocked
    .filter((rule) => rule.category === "training")
    .map((rule) => rule.botName);
  const parts = [
    searchBlocked.length ? `search/fetch: ${searchBlocked.join(", ")}` : null,
    trainingBlocked.length ? `training: ${trainingBlocked.join(", ")}` : null,
  ].filter(Boolean);
  return `${d.domain}: ${files}. Blocked bots (${blocked.length}): ${parts.join("; ")}.`;
}

export const getAiBotAnalyticsTool = defineBotTool({
  name: "get_ai_bot_analytics",
  title: "Get AI bot analytics",
  input: getAiBotAnalyticsSchema,
  output: aiBotAnalyticsOutput,
  readOnly: true,
  openWorld: false,
  description:
    "Read recorded AI crawler hits (search/user-fetch vs training), AI referral visits, error paths (4xx/5xx), top crawled paths, and crawledVsCited (comparing owned paths crawled by AI bots against owned paths cited in the selected or latest AI visibility run). Uses no credits. If totalBotHits and referralHits are 0, ingest tracking has not recorded hits yet.",
  execute: (s, a, baseUrl) => s.getBotAnalytics(a, baseUrl),
  summarize: summarizeBotAnalytics,
});

export const checkAiReadinessTool = defineBotTool({
  name: "check_ai_readiness",
  title: "Check AI readiness",
  input: checkAiReadinessSchema,
  output: aiReadinessAuditOutput,
  readOnly: true,
  openWorld: true,
  description:
    "Fetch the project domain's robots.txt, llms.txt, and llms-full.txt through the SSRF guard and evaluate allow/block rules for 18 known AI crawlers (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot, Google-Extended, etc.). Uses no credits. Requires a website domain on the project.",
  execute: (s, a) => s.checkAiReadiness(a),
  summarize: summarizeAiReadiness,
});
