import type { BillingCustomerContext } from "@/server/billing/subscription";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import { publicFetch } from "@/server/lib/public-fetch";
import { readBoundedText } from "@/server/lib/scrape";
import type {
  AiSocialLink,
  AiSourceEnrichment,
} from "@/shared/ai-visibility-outreach";
import type {
  EnrichAiSourceInput,
  UpdateAiSourceOutreachInput,
} from "@/types/schemas/ai-visibility-outreach";
import {
  getSourceEnrichment,
  normalizeEnrichmentDomain,
  upsertSourceEnrichment,
} from "../repositories/aiSourceEnrichmentRepository";
import { extractContactsFromHtml } from "./aiSourceContactParser";

const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "OpenSEO-Outreach/1.0 (+https://openseo.so)";

async function safeFetchHtml(
  rawUrl: string,
): Promise<{ url: string; html: string } | null> {
  let current: string;
  try {
    current = await normalizeAndValidateStartUrl(rawUrl);
  } catch {
    return null;
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: Response;
    try {
      response = await publicFetch(current, {
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      return null;
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) return null;
      try {
        current = await normalizeAndValidateStartUrl(
          new URL(location, current).toString(),
        );
      } catch {
        return null;
      }
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml")
    ) {
      await response.body?.cancel();
      return null;
    }
    const html = await readBoundedText(response);
    return html ? { url: current, html } : null;
  }

  return null;
}

function mergeSocialLinks(...lists: AiSocialLink[][]): AiSocialLink[] {
  const seen = new Set<string>();
  const out: AiSocialLink[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.url) || out.length >= 6) continue;
      seen.add(item.url);
      out.push(item);
    }
  }
  return out;
}

async function fetchDomainAuthority(
  domain: string,
  billing: BillingCustomerContext,
): Promise<{ domainRank: number | null; referringDomains: number | null }> {
  try {
    if (!(await hasDataforseoAccess())) {
      return { domainRank: null, referringDomains: null };
    }
    const client = createDataforseoClient(billing);
    const summary = await client.backlinks.summary({
      target: domain,
      includeSubdomains: true,
    });
    return {
      domainRank:
        summary.rank != null && Number.isFinite(summary.rank)
          ? Math.round(summary.rank)
          : null,
      referringDomains:
        summary.referring_domains != null &&
        Number.isFinite(summary.referring_domains)
          ? Math.round(summary.referring_domains)
          : null,
    };
  } catch {
    return { domainRank: null, referringDomains: null };
  }
}

async function scrapeSourceContacts(primaryUrl: string, origin: string) {
  let authorName: string | null = null;
  const emails: string[] = [];
  let contactUrl: string | null = null;
  let socialLinks: AiSocialLink[] = [];
  const discoveredContactUrls: string[] = [];

  const primary = await safeFetchHtml(primaryUrl);
  if (primary) {
    const extracted = extractContactsFromHtml(primary.html, primary.url);
    authorName = extracted.authorName;
    emails.push(...extracted.emails);
    socialLinks = mergeSocialLinks(socialLinks, extracted.socialLinks);
    contactUrl = extracted.contactUrls[0] ?? null;
    discoveredContactUrls.push(...extracted.contactUrls);
  }

  if (emails.length === 0) {
    const candidates = [
      ...new Set(
        [
          ...discoveredContactUrls,
          `${origin}/contact`,
          `${origin}/about`,
        ].filter((u) => u !== primaryUrl),
      ),
    ].slice(0, 2);
    for (const candidate of candidates) {
      const page = await safeFetchHtml(candidate);
      if (!page) continue;
      const extracted = extractContactsFromHtml(page.html, page.url);
      if (!authorName && extracted.authorName) {
        authorName = extracted.authorName;
      }
      if (extracted.emails.length > 0) {
        emails.push(...extracted.emails);
        contactUrl = contactUrl ?? page.url;
      } else if (!contactUrl && /contact/i.test(page.url)) {
        contactUrl = page.url;
      }
      socialLinks = mergeSocialLinks(socialLinks, extracted.socialLinks);
      if (emails.length > 0) break;
    }
  }

  return {
    authorName,
    contactEmail: emails[0] ?? null,
    contactUrl,
    socialLinks,
  };
}

/**
 * On-demand enrichment of a cited source: SSRF-safe HTML crawl for contact
 * info plus optional DataForSEO backlink authority summary.
 */
export async function enrichAiSource(
  input: EnrichAiSourceInput,
  billing: BillingCustomerContext,
): Promise<AiSourceEnrichment> {
  const domain = normalizeEnrichmentDomain(input.domain);
  const startUrl = input.url?.trim() || `https://${domain}/`;
  let origin = `https://${domain}`;
  try {
    origin = new URL(startUrl).origin;
  } catch {
    origin = `https://${domain}`;
  }

  const [existing, contacts, authority] = await Promise.all([
    getSourceEnrichment(input.projectId, domain),
    scrapeSourceContacts(startUrl, origin),
    input.includeAuthority
      ? fetchDomainAuthority(domain, billing)
      : Promise.resolve({ domainRank: null, referringDomains: null }),
  ]);

  const now = new Date().toISOString();
  return upsertSourceEnrichment({
    id: existing?.id ?? crypto.randomUUID(),
    projectId: input.projectId,
    domain,
    url: input.url?.trim() ?? existing?.url ?? null,
    domainRank: authority.domainRank ?? existing?.domainRank ?? null,
    referringDomains:
      authority.referringDomains ?? existing?.referringDomains ?? null,
    authorName: contacts.authorName ?? existing?.authorName ?? null,
    contactEmail: contacts.contactEmail ?? existing?.contactEmail ?? null,
    contactUrl: contacts.contactUrl ?? existing?.contactUrl ?? null,
    socialLinksJson: JSON.stringify(
      contacts.socialLinks.length
        ? contacts.socialLinks
        : (existing?.socialLinks ?? []),
    ),
    notes: existing?.notes ?? null,
    outreachStatus: existing?.outreachStatus ?? "none",
    enrichedAt: now,
    updatedAt: now,
  });
}

/** Updates outreach status and/or notes without re-crawling the source. */
export async function updateAiSourceOutreach(
  input: UpdateAiSourceOutreachInput,
): Promise<AiSourceEnrichment> {
  const domain = normalizeEnrichmentDomain(input.domain);
  const existing = await getSourceEnrichment(input.projectId, domain);
  const now = new Date().toISOString();
  return upsertSourceEnrichment({
    id: existing?.id ?? crypto.randomUUID(),
    projectId: input.projectId,
    domain,
    url: input.url?.trim() ?? existing?.url ?? null,
    domainRank: existing?.domainRank ?? null,
    referringDomains: existing?.referringDomains ?? null,
    authorName: existing?.authorName ?? null,
    contactEmail: existing?.contactEmail ?? null,
    contactUrl: existing?.contactUrl ?? null,
    socialLinksJson: existing ? JSON.stringify(existing.socialLinks) : null,
    notes: input.notes !== undefined ? input.notes : (existing?.notes ?? null),
    outreachStatus: input.outreachStatus ?? existing?.outreachStatus ?? "none",
    enrichedAt: existing?.enrichedAt ?? null,
    updatedAt: now,
  });
}
