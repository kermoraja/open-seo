import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { getOpenRouterProvider } from "@/server/lib/openrouter";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { getPublicOrigin } from "@/server/mcp/public-origin";
import { captureMetaSetupStep, MetaSetupEvent } from "@/server/referrals/meta";
import { AiVisibilityService } from "@/server/features/ai-visibility/services/AiVisibilityService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { generateAiPromptsSchema } from "@/types/schemas/aiPromptSuggestions";
import {
  researchAiPromptsSchema,
  updateAiResearchKeywordsSchema,
} from "@/types/schemas/aiPromptResearch";
import {
  aiProjectSchema,
  saveAiTrackerSchema,
  estimateAiCostSchema,
  setAiScheduleSchema,
  runAiCheckSchema,
  getAiRunSchema,
  aiPageResultsSchema,
  aiSourcesSchema,
  aiAnswerSchema,
  aiExportSchema,
  aiTrendSchema,
  aiTrendBreakdownSchema,
  startAiResearchSetupSchema,
  analyzeAiSentimentSchema,
} from "@/types/schemas/ai-visibility";
import {
  enrichAiSourceSchema,
  updateAiSourceOutreachSchema,
  listAiRecommendationsSchema,
  generateAiRecommendationsSchema,
  updateAiRecommendationStatusSchema,
} from "@/types/schemas/ai-visibility-outreach";
import {
  checkAiReadinessSchema,
  createAiBotKeySchema,
  getAiBotAnalyticsSchema,
  revokeAiBotKeySchema,
} from "@/types/schemas/ai-bots";

export const generateAiVisibilityPrompts = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(generateAiPromptsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.generatePrompts(
      { ...data, projectId: context.projectId },
      context,
    ),
  );

export const researchAiVisibilityPrompts = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(researchAiPromptsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.researchPrompts(
      { ...data, projectId: context.projectId },
      context,
    ),
  );

export const getAiResearchSetup = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiProjectSchema)
  .handler(async ({ context }) => {
    const setup = await AiVisibilityService.getResearchSetup({
      projectId: context.projectId,
    });
    // Only starting research needs a key. Saved results and in-progress
    // work remain accessible if the deployment changes its configuration.
    if (
      (setup.status === "none" || setup.status === "failed") &&
      !(await isHostedServerAuthMode()) &&
      !(await getOpenRouterProvider())
    ) {
      return { ...setup, status: "needs_openrouter_key" as const };
    }
    return setup;
  });

export const startAiResearchSetup = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(startAiResearchSetupSchema)
  .handler(async ({ data, context }) => {
    const setup = await AiVisibilityService.startResearchSetup(
      { projectId: context.projectId, website: data.website },
      context,
      { runSeededTracking: true },
    );
    if (data.website && !context.project.domain) {
      await captureMetaSetupStep(
        MetaSetupEvent.WebsiteAdded,
        context.organizationId,
        getRequest(),
      );
    }
    return setup;
  });

export const listAiResearchKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiProjectSchema)
  .handler(({ context }) =>
    AiVisibilityService.listResearchKeywords({ projectId: context.projectId }),
  );

export const updateAiResearchKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateAiResearchKeywordsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.updateResearchKeywords({
      ...data,
      projectId: context.projectId,
    }),
  );

export const getAiVisibilityTracker = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiProjectSchema)
  .handler(({ context }) =>
    AiVisibilityService.getTracker({ projectId: context.projectId }),
  );

export const saveAiVisibilityTracker = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(saveAiTrackerSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.saveTracker({ ...data, projectId: context.projectId }),
  );

export const estimateAiVisibilityCost = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(estimateAiCostSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.estimateCost({ ...data, projectId: context.projectId }),
  );

export const setAiVisibilitySchedule = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(setAiScheduleSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.setSchedule(
      { ...data, projectId: context.projectId },
      context,
    ),
  );

export const runAiVisibilityCheck = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(runAiCheckSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.runCheck(
      { ...data, projectId: context.projectId },
      context,
    ),
  );

export const getAiVisibilityRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getAiRunSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getRun({ ...data, projectId: context.projectId }),
  );

export const getAiVisibilityResults = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiPageResultsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getPageResults({
      ...data,
      projectId: context.projectId,
    }),
  );

export const getAiVisibilitySources = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiSourcesSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getSources({ ...data, projectId: context.projectId }),
  );

export const getAiVisibilityTrend = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiTrendSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getTrend({ ...data, projectId: context.projectId }),
  );

export const getAiVisibilityTrendBreakdown = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiTrendBreakdownSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getTrendBreakdown({
      ...data,
      projectId: context.projectId,
    }),
  );

export const getAiVisibilityAnswer = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiAnswerSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getAnswer({ ...data, projectId: context.projectId }),
  );

export const exportAiVisibilityData = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiExportSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.exportData(
      { ...data, projectId: context.projectId },
      getPublicOrigin(getRequest()),
    ),
  );

export const analyzeAiVisibilitySentiment = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(analyzeAiSentimentSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.analyzeSentiment({
      ...data,
      projectId: context.projectId,
    }),
  );

export const enrichAiVisibilitySource = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(enrichAiSourceSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.enrichSource(
      { ...data, projectId: context.projectId },
      context,
    ),
  );

export const updateAiVisibilitySourceOutreach = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(updateAiSourceOutreachSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.updateSourceOutreach({
      ...data,
      projectId: context.projectId,
    }),
  );

export const getAiVisibilityRecommendations = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(listAiRecommendationsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.listRecommendations({
      ...data,
      projectId: context.projectId,
    }),
  );

export const generateAiVisibilityRecommendations = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(generateAiRecommendationsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.generateRecommendations({
      ...data,
      projectId: context.projectId,
    }),
  );

export const updateAiVisibilityRecommendationStatus = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(updateAiRecommendationStatusSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.updateRecommendationStatus({
      ...data,
      projectId: context.projectId,
    }),
  );

export const getAiBotAnalytics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getAiBotAnalyticsSchema)
  .handler(({ data, context }) =>
    AiVisibilityService.getBotAnalytics(
      { ...data, projectId: context.projectId },
      getPublicOrigin(getRequest()),
    ),
  );

export const listAiBotKeys = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(aiProjectSchema)
  .handler(({ context }) =>
    AiVisibilityService.listBotKeys({ projectId: context.projectId }),
  );

export const createAiBotKey = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(createAiBotKeySchema)
  .handler(({ data, context }) =>
    AiVisibilityService.createBotKey({
      ...data,
      projectId: context.projectId,
    }),
  );

export const revokeAiBotKey = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(revokeAiBotKeySchema)
  .handler(({ data, context }) =>
    AiVisibilityService.revokeBotKey({
      ...data,
      projectId: context.projectId,
    }),
  );

export const checkAiReadiness = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(checkAiReadinessSchema)
  .handler(({ context }) =>
    AiVisibilityService.checkAiReadiness({ projectId: context.projectId }),
  );
