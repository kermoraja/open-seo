export type BotSnippetKind = "cloudflare" | "vps" | "beacon";

export function buildCloudflareWorkerSnippet(
  ingestUrl: string,
  apiKey: string,
): string {
  return `// Cloudflare Worker: logs AI bots and AI referrals asynchronously (~0ms overhead)
const AI_BOT_RE =
  /OAI-SearchBot|ChatGPT-User|GPTBot|Claude-User|Claude-Web|ClaudeBot|anthropic-ai|Perplexity-User|PerplexityBot|Google-Extended|Applebot-Extended|Bytespider|CCBot|Meta-ExternalAgent|Meta-ExternalFetcher|Grok|Amazonbot|cohere-ai|Diffbot/i;
const AI_REF_RE =
  /(chatgpt\\.com|chat\\.openai\\.com|perplexity\\.ai|claude\\.ai|gemini\\.google\\.com|copilot\\.microsoft\\.com|grok\\.com|x\\.ai|you\\.com|poe\\.com|meta\\.ai)$/i;

const INGEST_URL = ${JSON.stringify(ingestUrl)};
const BOT_KEY = ${JSON.stringify(apiKey)};

export default {
  async fetch(request, env, ctx) {
    const response = await fetch(request);
    const ua = request.headers.get("user-agent") || "";
    const ref = request.headers.get("referer") || "";
    let refHost = "";
    try { refHost = ref ? new URL(ref).hostname : ""; } catch {}

    if (AI_BOT_RE.test(ua) || AI_REF_RE.test(refHost)) {
      const url = new URL(request.url);
      ctx.waitUntil(
        fetch(INGEST_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Bot-Key": BOT_KEY,
          },
          body: JSON.stringify({
            path: url.pathname,
            status: response.status,
            userAgent: ua,
            referrer: ref,
            timestamp: new Date().toISOString(),
          }),
        }).catch(() => {})
      );
    }
    return response;
  },
};`;
}

export function buildVpsShipperSnippet(
  ingestUrl: string,
  apiKey: string,
): string {
  return `# Save as ship-ai-bots.mjs (Node 20+, zero dependencies)
# Usage: INGEST_URL=${ingestUrl} BOT_KEY=${apiKey} LOG_FILE=/var/log/nginx/access.log node ship-ai-bots.mjs
import { open } from "node:fs/promises";

const INGEST_URL = process.env.INGEST_URL;
const BOT_KEY = process.env.BOT_KEY;
const LOG_FILE = process.env.LOG_FILE || "/var/log/nginx/access.log";
const AI_RE =
  /OAI-SearchBot|ChatGPT-User|GPTBot|Claude-User|Claude-Web|ClaudeBot|anthropic-ai|Perplexity-User|PerplexityBot|Google-Extended|Applebot-Extended|Bytespider|CCBot|Meta-ExternalAgent|Grok|chatgpt\\.com|perplexity\\.ai|claude\\.ai|gemini\\.google\\.com|copilot\\.microsoft\\.com|grok\\.com/i;
// Nginx combined log: ip - - [date] "METHOD /path HTTP/x" status size "ref" "ua"
const LINE_RE = /"\\S+\\s+(\\S+)\\s+HTTP\\/\\S+"\\s+(\\d{3})\\s+\\S+\\s+"([^"]*)"\\s+"([^"]*)"/;

const queue = [];
const flush = async () => {
  if (!queue.length) return;
  const batch = queue.splice(0, 100);
  await fetch(INGEST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Bot-Key": BOT_KEY },
    body: JSON.stringify({ events: batch }),
  }).catch((err) => console.error("ai-bots flush error:", err.message));
};
setInterval(flush, 5000);

const fh = await open(LOG_FILE, "r");
let offset = (await fh.stat()).size;
setInterval(async () => {
  const { size } = await fh.stat();
  if (size <= offset) { offset = size; return; }
  const buf = Buffer.alloc(size - offset);
  await fh.read(buf, 0, buf.length, offset);
  offset = size;
  for (const line of buf.toString("utf8").split("\\n")) {
    if (!AI_RE.test(line)) continue;
    const m = LINE_RE.exec(line);
    if (!m) continue;
    queue.push({
      path: m[1],
      status: Number(m[2]),
      referrer: m[3] === "-" ? "" : m[3],
      userAgent: m[4] === "-" ? "" : m[4],
      timestamp: new Date().toISOString(),
    });
  }
}, 2000);

# Optional Docker sidecar snippet:
# ai-bot-shipper:
#   image: node:20-alpine
#   command: ["node", "/app/ship-ai-bots.mjs"]
#   environment:
#     INGEST_URL: ${ingestUrl}
#     BOT_KEY: ${apiKey}
#     LOG_FILE: /logs/access.log
#   volumes:
#     - ./ship-ai-bots.mjs:/app/ship-ai-bots.mjs:ro
#     - /var/log/nginx:/logs:ro`;
}

export function buildReferralBeaconSnippet(
  ingestUrl: string,
  apiKey: string,
): string {
  return `<script>
(function () {
  var ref = document.referrer || "";
  if (!ref) return;
  var host;
  try { host = new URL(ref).hostname.toLowerCase(); } catch (e) { return; }
  var domains = [
    "chatgpt.com", "chat.openai.com", "perplexity.ai", "claude.ai",
    "gemini.google.com", "copilot.microsoft.com", "grok.com", "x.ai",
    "you.com", "poe.com", "meta.ai"
  ];
  var matched = domains.some(function (d) {
    return host === d || host.endsWith("." + d);
  });
  if (!matched) return;
  fetch(${JSON.stringify(ingestUrl)}, {
    method: "POST",
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
      "X-Bot-Key": ${JSON.stringify(apiKey)}
    },
    body: JSON.stringify({
      path: location.pathname,
      status: 200,
      referrer: ref,
      timestamp: new Date().toISOString()
    })
  }).catch(function () {});
})();
</script>`;
}

export function getBotSnippet(
  kind: BotSnippetKind,
  ingestUrl: string,
  apiKey: string,
): string {
  const key = apiKey || "YOUR_BOT_API_KEY";
  if (kind === "cloudflare") {
    return buildCloudflareWorkerSnippet(ingestUrl, key);
  }
  if (kind === "vps") {
    return buildVpsShipperSnippet(ingestUrl, key);
  }
  return buildReferralBeaconSnippet(ingestUrl, key);
}
