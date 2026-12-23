import robotsParser from "robots-parser";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { publicFetch } from "@/server/lib/public-fetch";
import { readBoundedText } from "@/server/lib/scrape";
import {
  AI_BOT_DIRECTORY,
  type AiReadinessAudit,
  type AiReadinessBotRule,
  type AiReadinessFileStatus,
} from "@/shared/ai-bots";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { AiVisibilityError } from "./aiVisibilityErrors";

const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const PREVIEW_LIMIT = 600;
const USER_AGENT = "OpenSEO-AiReadiness/1.0 (+https://openseo.so)";

interface FetchedTextFile {
  finalUrl: string;
  statusCode: number | null;
  contentType: string;
  text: string | null;
  error: string | null;
}

async function safeFetchTextFile(rawUrl: string): Promise<FetchedTextFile> {
  let current: string;
  try {
    current = await normalizeAndValidateStartUrl(rawUrl);
  } catch {
    return {
      finalUrl: rawUrl,
      statusCode: null,
      contentType: "",
      text: null,
      error: "Blocked or invalid URL",
    };
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: Response;
    try {
      response = await publicFetch(current, {
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/plain,text/markdown,*/*;q=0.1",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      return {
        finalUrl: current,
        statusCode: null,
        contentType: "",
        text: null,
        error: "Could not reach server",
      };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) {
        return {
          finalUrl: current,
          statusCode: response.status,
          contentType: "",
          text: null,
          error: "Redirect without Location header",
        };
      }
      try {
        current = await normalizeAndValidateStartUrl(
          new URL(location, current).toString(),
        );
      } catch {
        return {
          finalUrl: current,
          statusCode: null,
          contentType: "",
          text: null,
          error: "Redirect blocked by safety policy",
        };
      }
      continue;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok) {
      await response.body?.cancel();
      return {
        finalUrl: current,
        statusCode: response.status,
        contentType,
        text: null,
        error: null,
      };
    }

    const text = await readBoundedText(response);
    return {
      finalUrl: current,
      statusCode: response.status,
      contentType,
      text,
      error: text === null ? "File exceeded size limit" : null,
    };
  }

  return {
    finalUrl: current,
    statusCode: null,
    contentType: "",
    text: null,
    error: "Too many redirects",
  };
}

function looksLikeHtml(contentType: string, text: string): boolean {
  if (/text\/html|application\/xhtml\+xml/i.test(contentType)) return true;
  const head = text.trimStart().slice(0, 64).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

function toFileStatus(file: FetchedTextFile): AiReadinessFileStatus {
  if (file.error) {
    return {
      url: file.finalUrl,
      exists: false,
      statusCode: file.statusCode,
      sizeBytes: null,
      preview: null,
      note: file.error,
    };
  }
  if (!file.text || file.statusCode === null || file.statusCode >= 400) {
    return {
      url: file.finalUrl,
      exists: false,
      statusCode: file.statusCode,
      sizeBytes: null,
      preview: null,
      note:
        file.statusCode === 404 || file.statusCode === 410
          ? "Not found"
          : file.statusCode
            ? `HTTP ${file.statusCode}`
            : "Not available",
    };
  }
  if (looksLikeHtml(file.contentType, file.text)) {
    return {
      url: file.finalUrl,
      exists: false,
      statusCode: file.statusCode,
      sizeBytes: null,
      preview: null,
      note: "Returned HTML page instead of plain text",
    };
  }
  const sizeBytes = new TextEncoder().encode(file.text).byteLength;
  return {
    url: file.finalUrl,
    exists: true,
    statusCode: file.statusCode,
    sizeBytes,
    preview: file.text.slice(0, PREVIEW_LIMIT),
    note: null,
  };
}

function parseExplicitUserAgents(robotsText: string): Set<string> {
  const agents = new Set<string>();
  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.split("#")[0]?.trim() ?? "";
    const match = /^user-agent\s*:\s*(.+)$/i.exec(line);
    if (match?.[1]) {
      agents.add(match[1].trim().toLowerCase());
    }
  }
  return agents;
}

export function evaluateRobotsForAiBots(
  origin: string,
  robotsText: string | null,
): AiReadinessBotRule[] {
  if (!robotsText) {
    return AI_BOT_DIRECTORY.map((bot) => ({
      botName: bot.name,
      category: bot.category,
      operator: bot.operator,
      status: "no_rule",
      matchedAgent: null,
    }));
  }

  const parsed = robotsParser(`${origin}/robots.txt`, robotsText);
  const explicitAgents = parseExplicitUserAgents(robotsText);
  const hasWildcard = explicitAgents.has("*");
  const rootUrl = `${origin}/`;

  return AI_BOT_DIRECTORY.map((bot) => {
    const hasExplicit = explicitAgents.has(bot.name.toLowerCase());
    const allowed = parsed.isAllowed(rootUrl, bot.name) ?? true;
    const matchedAgent = hasExplicit ? bot.name : hasWildcard ? "*" : null;

    if (!allowed) {
      return {
        botName: bot.name,
        category: bot.category,
        operator: bot.operator,
        status: "blocked",
        matchedAgent,
      };
    }

    return {
      botName: bot.name,
      category: bot.category,
      operator: bot.operator,
      status: hasExplicit ? "allowed" : "no_rule",
      matchedAgent,
    };
  });
}

export async function runAiReadinessAudit(input: {
  projectId: string;
}): Promise<AiReadinessAudit> {
  const project = await repo.getProject(input.projectId);
  if (!project?.domain) {
    throw new AiVisibilityError(
      "DOMAIN_REQUIRED",
      "Set a website domain on this project before checking AI readiness.",
    );
  }

  let rootUrl: string;
  try {
    rootUrl = await normalizeAndValidateStartUrl(project.domain);
  } catch {
    throw new AiVisibilityError(
      "INVALID_DOMAIN",
      "The project domain could not be validated for fetching.",
    );
  }

  const origin = new URL(rootUrl).origin;
  const [robotsFile, llmsFile, llmsFullFile] = await Promise.all([
    safeFetchTextFile(`${origin}/robots.txt`),
    safeFetchTextFile(`${origin}/llms.txt`),
    safeFetchTextFile(`${origin}/llms-full.txt`),
  ]);

  const robotsTxt = toFileStatus(robotsFile);
  const robotsText = robotsTxt.exists ? robotsFile.text : null;

  return {
    checkedAt: new Date().toISOString(),
    domain: project.domain,
    origin,
    robotsTxt,
    llmsTxt: toFileStatus(llmsFile),
    llmsFullTxt: toFileStatus(llmsFullFile),
    botRules: evaluateRobotsForAiBots(origin, robotsText),
  };
}
