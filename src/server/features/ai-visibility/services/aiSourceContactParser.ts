import { Parser } from "htmlparser2";
import { safeHttpUrl } from "@/shared/safe-url";
import type { AiSocialLink } from "@/shared/ai-visibility-outreach";

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const JUNK_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "sentry.io",
  "sentry.wixpress.com",
  "wixpress.com",
  "cloudflare.com",
  "schema.org",
  "w3.org",
  "yourdomain.com",
  "domain.com",
  "email.com",
]);
const JUNK_LOCAL_PARTS = new Set([
  "noreply",
  "no-reply",
  "donotreply",
  "do-not-reply",
  "privacy",
  "abuse",
  "legal",
  "postmaster",
  "unsubscribe",
  "mailer-daemon",
  "hostmaster",
]);
const ASSET_EXT_RE = /\.(png|jpg|jpeg|gif|svg|webp|ico|css|js)$/i;
const CONTACT_PATH_RE = /\/(contact|contact-us|kontakt|get-in-touch)\b/i;
const SECONDARY_CONTACT_PATH_RE = /\/(about|about-us|editorial|press|team)\b/i;
const MAX_JSON_LD_BYTES = 100_000;
const MAX_SOCIAL_LINKS = 6;

export interface ExtractedContacts {
  authorName: string | null;
  emails: string[];
  contactUrls: string[];
  socialLinks: AiSocialLink[];
}

function normalizeEmail(raw: string): string | null {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // keep raw
  }
  const cleaned = decoded
    .replace(/^mailto:/i, "")
    .split(/[?#]/, 1)[0]
    .trim()
    .toLowerCase();
  if (!cleaned || cleaned.length > 160 || !EMAIL_RE.test(cleaned)) return null;
  if (ASSET_EXT_RE.test(cleaned)) return null;
  const [local, domain] = cleaned.split("@");
  if (!local || !domain) return null;
  if (JUNK_LOCAL_PARTS.has(local)) return null;
  if (
    JUNK_EMAIL_DOMAINS.has(domain) ||
    domain.endsWith(".wixpress.com") ||
    domain.endsWith(".sentry.io")
  ) {
    return null;
  }
  return cleaned;
}

function normalizeSocialLink(raw: string): AiSocialLink | null {
  const safe = safeHttpUrl(raw);
  if (!safe) return null;
  let parsed: URL;
  try {
    parsed = new URL(safe);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const path = parsed.pathname;
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
    if (!/^\/(in|company)\/[^/]+/i.test(path)) return null;
    parsed.search = "";
    parsed.hash = "";
    return { platform: "linkedin", url: parsed.toString() };
  }
  if (host === "x.com" || host === "twitter.com") {
    const first = path.split("/").filter(Boolean)[0]?.toLowerCase();
    if (
      !first ||
      ["intent", "share", "search", "home", "hashtag", "i"].includes(first)
    ) {
      return null;
    }
    parsed.search = "";
    parsed.hash = "";
    return { platform: "x", url: parsed.toString() };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function walkJsonLd(
  node: unknown,
  out: {
    authors: string[];
    emails: string[];
    socials: string[];
  },
  depth = 0,
) {
  if (depth > 6 || node == null) return;
  if (Array.isArray(node)) {
    for (const item of node) walkJsonLd(item, out, depth + 1);
    return;
  }
  if (!isRecord(node)) return;

  if (typeof node.email === "string") out.emails.push(node.email);
  if (typeof node.sameAs === "string") out.socials.push(node.sameAs);
  else if (Array.isArray(node.sameAs)) {
    for (const s of node.sameAs) {
      if (typeof s === "string") out.socials.push(s);
    }
  }

  const author = node.author;
  if (typeof author === "string") out.authors.push(author);
  else if (isRecord(author) && typeof author.name === "string") {
    out.authors.push(author.name);
  } else if (Array.isArray(author)) {
    for (const entry of author) {
      if (typeof entry === "string") out.authors.push(entry);
      else if (isRecord(entry) && typeof entry.name === "string") {
        out.authors.push(entry.name);
      }
    }
  }

  if (node.publisher) walkJsonLd(node.publisher, out, depth + 1);
  if (node.contactPoint) walkJsonLd(node.contactPoint, out, depth + 1);
  if (Array.isArray(node["@graph"])) {
    walkJsonLd(node["@graph"], out, depth + 1);
  }
}

function cleanName(value: string): string | null {
  const trimmed = value.replace(/\s+/g, " ").trim().replace(/^@/, "");
  if (!trimmed || trimmed.length > 100 || /^https?:\/\//i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Extracts public contact metadata (author, emails, contact page URLs, and
 * LinkedIn/X links) from HTML using htmlparser2's streaming parser.
 */
export function extractContactsFromHtml(
  html: string,
  pageUrl: string,
): ExtractedContacts {
  let base: URL | null = null;
  try {
    base = new URL(pageUrl);
  } catch {
    base = null;
  }
  const baseHost = base?.hostname.toLowerCase().replace(/^www\./, "") ?? "";

  const metaAuthors: string[] = [];
  const jsonLdBlocks: string[] = [];
  const emailSet = new Set<string>();
  const primaryContactUrls = new Set<string>();
  const secondaryContactUrls = new Set<string>();
  const socialMap = new Map<string, AiSocialLink>();

  let inJsonLd = false;
  let currentJsonLd = "";

  const addSocial = (raw: string) => {
    if (socialMap.size >= MAX_SOCIAL_LINKS) return;
    const social = normalizeSocialLink(raw);
    if (social && !socialMap.has(social.url)) {
      socialMap.set(social.url, social);
    }
  };

  const addEmail = (raw: string) => {
    const email = normalizeEmail(raw);
    if (email) emailSet.add(email);
  };

  const handleLink = (href: string) => {
    if (!href) return;
    if (/^mailto:/i.test(href)) {
      addEmail(href);
      return;
    }
    if (!base) return;
    let resolved: URL;
    try {
      resolved = new URL(href, base);
    } catch {
      return;
    }
    const safe = safeHttpUrl(resolved.toString());
    if (!safe) return;
    const social = normalizeSocialLink(safe);
    if (social) {
      if (socialMap.size < MAX_SOCIAL_LINKS && !socialMap.has(social.url)) {
        socialMap.set(social.url, social);
      }
      return;
    }
    const host = resolved.hostname.toLowerCase().replace(/^www\./, "");
    if (!baseHost || host !== baseHost) return;
    resolved.hash = "";
    const path = resolved.pathname;
    if (CONTACT_PATH_RE.test(path)) {
      primaryContactUrls.add(resolved.toString());
    } else if (SECONDARY_CONTACT_PATH_RE.test(path)) {
      secondaryContactUrls.add(resolved.toString());
    }
  };

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (name === "meta") {
          const key = (attribs.name ?? attribs.property ?? "").toLowerCase();
          const content = attribs.content?.trim();
          if (
            content &&
            (key === "author" ||
              key === "article:author" ||
              key === "twitter:creator")
          ) {
            metaAuthors.push(content);
          }
          return;
        }
        if (
          name === "script" &&
          attribs.type?.toLowerCase().includes("ld+json")
        ) {
          inJsonLd = true;
          currentJsonLd = "";
          return;
        }
        if (name === "a" && attribs.href) {
          handleLink(attribs.href.trim());
        }
      },
      ontext(text) {
        if (inJsonLd && currentJsonLd.length < MAX_JSON_LD_BYTES) {
          currentJsonLd += text;
        }
      },
      onclosetag(name) {
        if (name === "script" && inJsonLd) {
          inJsonLd = false;
          if (currentJsonLd.trim()) jsonLdBlocks.push(currentJsonLd);
          currentJsonLd = "";
        }
      },
    },
    { decodeEntities: true },
  );

  parser.write(html);
  parser.end();

  const jsonLdOut = {
    authors: [] as string[],
    emails: [] as string[],
    socials: [] as string[],
  };
  for (const block of jsonLdBlocks) {
    try {
      const parsed: unknown = JSON.parse(block);
      walkJsonLd(parsed, jsonLdOut);
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }
  for (const email of jsonLdOut.emails) addEmail(email);
  for (const social of jsonLdOut.socials) addSocial(social);

  const authorCandidates = [...metaAuthors, ...jsonLdOut.authors]
    .map(cleanName)
    .filter((n): n is string => n !== null);

  return {
    authorName: authorCandidates[0] ?? null,
    emails: [...emailSet].slice(0, 5),
    contactUrls: [...primaryContactUrls, ...secondaryContactUrls].slice(0, 4),
    socialLinks: [...socialMap.values()],
  };
}
