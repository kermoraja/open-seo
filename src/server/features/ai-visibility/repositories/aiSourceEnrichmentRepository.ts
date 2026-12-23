import { and, eq, inArray } from "drizzle-orm";
import { chunk } from "remeda";
import { z } from "zod";
import { db } from "@/db";
import { aiSourceEnrichment } from "@/db/schema";
import type {
  AiSocialLink,
  AiSourceEnrichment,
} from "@/shared/ai-visibility-outreach";

const socialLinksArraySchema = z.array(
  z.object({
    platform: z.enum(["linkedin", "x"]),
    url: z.string(),
  }),
);

export function normalizeEnrichmentDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
}

function parseSocialLinks(json: string | null): AiSocialLink[] {
  if (!json) return [];
  try {
    const parsed = socialLinksArraySchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function toEnrichmentDto(
  row: typeof aiSourceEnrichment.$inferSelect,
): AiSourceEnrichment {
  return {
    id: row.id,
    projectId: row.projectId,
    domain: row.domain,
    url: row.url,
    domainRank: row.domainRank,
    referringDomains: row.referringDomains,
    authorName: row.authorName,
    contactEmail: row.contactEmail,
    contactUrl: row.contactUrl,
    socialLinks: parseSocialLinks(row.socialLinksJson),
    notes: row.notes,
    outreachStatus: row.outreachStatus,
    enrichedAt: row.enrichedAt,
    updatedAt: row.updatedAt,
  };
}

export async function listSourceEnrichmentsByDomains(
  projectId: string,
  domains: string[],
): Promise<Map<string, AiSourceEnrichment>> {
  const unique = [...new Set(domains.map(normalizeEnrichmentDomain))].filter(
    Boolean,
  );
  const map = new Map<string, AiSourceEnrichment>();
  if (!unique.length) return map;
  for (const batch of chunk(unique, 80)) {
    const rows = await db
      .select()
      .from(aiSourceEnrichment)
      .where(
        and(
          eq(aiSourceEnrichment.projectId, projectId),
          inArray(aiSourceEnrichment.domain, batch),
        ),
      );
    for (const row of rows) {
      map.set(row.domain, toEnrichmentDto(row));
    }
  }
  return map;
}

export async function getSourceEnrichment(
  projectId: string,
  domain: string,
): Promise<AiSourceEnrichment | null> {
  const normalized = normalizeEnrichmentDomain(domain);
  if (!normalized) return null;
  const [row] = await db
    .select()
    .from(aiSourceEnrichment)
    .where(
      and(
        eq(aiSourceEnrichment.projectId, projectId),
        eq(aiSourceEnrichment.domain, normalized),
      ),
    )
    .limit(1);
  return row ? toEnrichmentDto(row) : null;
}

export async function upsertSourceEnrichment(
  values: typeof aiSourceEnrichment.$inferInsert,
): Promise<AiSourceEnrichment> {
  const [row] = await db
    .insert(aiSourceEnrichment)
    .values(values)
    .onConflictDoUpdate({
      target: [aiSourceEnrichment.projectId, aiSourceEnrichment.domain],
      set: {
        url: values.url,
        domainRank: values.domainRank,
        referringDomains: values.referringDomains,
        authorName: values.authorName,
        contactEmail: values.contactEmail,
        contactUrl: values.contactUrl,
        socialLinksJson: values.socialLinksJson,
        notes: values.notes,
        outreachStatus: values.outreachStatus,
        enrichedAt: values.enrichedAt,
        updatedAt: values.updatedAt,
      },
    })
    .returning();
  return toEnrichmentDto(row);
}
