import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { extractContactsFromHtml } from "./aiSourceContactParser";
import { enrichAiSource, updateAiSourceOutreach } from "./aiSourceEnrichment";
import { loadAiSources } from "./aiVisibilityResults";
import { configuration } from "./aiVisibilityTestFixtures";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const mocks = vi.hoisted(() => ({
  publicFetch: vi.fn<typeof fetch>(),
  normalizeAndValidateStartUrl: vi.fn<(url: string) => Promise<string>>(),
  hasDataforseoAccess: vi.fn<() => Promise<boolean>>(),
  backlinksSummary: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1" },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: mocks.publicFetch,
}));
vi.mock("@/server/lib/audit/url-policy", () => ({
  normalizeAndValidateStartUrl: mocks.normalizeAndValidateStartUrl,
}));
vi.mock("@/server/lib/provider-access", () => ({
  hasDataforseoAccess: mocks.hasDataforseoAccess,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    backlinks: { summary: mocks.backlinksSummary },
  }),
}));

const billing = {
  organizationId: "organization",
  userId: "user-1",
  userEmail: "team@openseo.so",
};

beforeEach(async () => {
  await testDb.seedProject();
  mocks.normalizeAndValidateStartUrl.mockImplementation(async (url) => {
    if (url.includes("127.0.0.1")) throw new Error("CRAWL_TARGET_BLOCKED");
    return url;
  });
  mocks.hasDataforseoAccess.mockResolvedValue(false);
  mocks.backlinksSummary.mockResolvedValue({
    rank: 64,
    referring_domains: 1200,
  });
  mocks.publicFetch.mockResolvedValue(new Response("", { status: 404 }));
});

describe("extractContactsFromHtml", () => {
  it("extracts author, filtered emails, contact page, and social links", () => {
    const html = `
      <html>
        <head>
          <meta name="author" content="Jane Editor" />
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":"Article","publisher":{"@type":"Organization","email":"editorial@guide.test","sameAs":["https://www.linkedin.com/company/guide-test","https://x.com/guidetest"]}}
          </script>
        </head>
        <body>
          <a href="mailto:noreply@guide.test">No reply</a>
          <a href="mailto:test@example.com">Placeholder</a>
          <a href="mailto:hello@guide.test?subject=Hi">Email us</a>
          <a href="/contact">Contact</a>
          <a href="https://twitter.com/intent/tweet?text=hi">Share</a>
          <a href="https://www.linkedin.com/in/jane-editor">LinkedIn</a>
        </body>
      </html>
    `;
    const result = extractContactsFromHtml(
      html,
      "https://guide.test/best-seo-tools",
    );
    expect(result.authorName).toBe("Jane Editor");
    expect(result.emails).toEqual(["hello@guide.test", "editorial@guide.test"]);
    expect(result.contactUrls).toEqual(["https://guide.test/contact"]);
    expect(result.socialLinks).toEqual([
      { platform: "linkedin", url: "https://www.linkedin.com/in/jane-editor" },
      {
        platform: "linkedin",
        url: "https://www.linkedin.com/company/guide-test",
      },
      { platform: "x", url: "https://x.com/guidetest" },
    ]);
  });
});

describe("enrichAiSource & outreach persistence", () => {
  it("falls back to /contact, blocks unsafe redirects, attaches authority, and preserves notes/status", async () => {
    await updateAiSourceOutreach({
      projectId: "project",
      domain: "www.Guide.test",
      outreachStatus: "to_contact",
      notes: "Strong listicle fit",
    });

    mocks.hasDataforseoAccess.mockResolvedValue(true);
    mocks.publicFetch.mockImplementation(async (input) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url === "https://guide.test/article") {
        return new Response(
          '<meta name="author" content="Alex Writer" /><a href="/contact">Contact</a>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      if (url === "https://guide.test/contact") {
        return new Response('<a href="mailto:press@guide.test">Press</a>', {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response("", { status: 404 });
    });

    const enriched = await enrichAiSource(
      {
        projectId: "project",
        domain: "guide.test",
        url: "https://guide.test/article",
        includeAuthority: true,
      },
      billing,
    );

    expect(enriched).toMatchObject({
      domain: "guide.test",
      authorName: "Alex Writer",
      contactEmail: "press@guide.test",
      contactUrl: "https://guide.test/contact",
      domainRank: 64,
      referringDomains: 1200,
      outreachStatus: "to_contact",
      notes: "Strong listicle fit",
    });

    // Unsafe redirect target must be rejected cleanly without throwing.
    mocks.publicFetch.mockResolvedValueOnce(
      new Response("", {
        status: 302,
        headers: { location: "http://127.0.0.1/admin" },
      }),
    );
    const blocked = await enrichAiSource(
      {
        projectId: "project",
        domain: "unsafe.test",
        url: "https://unsafe.test/page",
        includeAuthority: false,
      },
      billing,
    );
    expect(blocked.contactEmail).toBeNull();

    // Verify loadAiSources filters competitorGap and attaches saved enrichment.
    const config = configuration({
      engines: ["chatgpt"],
      prompts: [{ text: "Best SEO tool?" }],
    });
    await repo.saveConfiguration(config);
    const runId = "00000000-0000-4000-8000-000000000020";
    await repo.createRun(
      {
        id: runId,
        trackerId: config.tracker.id,
        projectId: "project",
        trigger: "manual",
        status: "completed",
        locationCode: 2840,
        languageCode: "en",
        createdAt: "2026-10-01T12:00:00.000Z",
        completedAt: "2026-10-01T12:01:00.000Z",
      },
      [
        {
          id: "obs-gap",
          runId,
          promptId: config.prompts[0].id,
          engine: "chatgpt",
          branded: false,
        },
      ],
    );
    await repo.persistAnswer({
      observationId: "obs-gap",
      values: { status: "completed", answerMarkdown: "Try Ahrefs." },
      sources: [
        {
          id: "src-1",
          observationId: "obs-gap",
          url: "https://guide.test/article",
          domain: "guide.test",
          title: "Best SEO Tools",
          position: 1,
        },
      ],
      matches: [
        {
          id: "m-own",
          observationId: "obs-gap",
          name: "OpenSEO",
          domain: "openseo.so",
          own: true,
          mentioned: false,
          cited: false,
          firstMention: null,
        },
        {
          id: "m-comp",
          observationId: "obs-gap",
          name: "Ahrefs",
          domain: "ahrefs.com",
          own: false,
          mentioned: true,
          cited: false,
          firstMention: 4,
        },
      ],
    });

    const sources = await loadAiSources({
      projectId: "project",
      runId,
      branded: "all",
      includeHistory: false,
      competitorGap: true,
      groupBy: "url",
      ownership: "all",
      limit: 25,
    });
    expect(sources.rows).toHaveLength(1);
    expect(sources.rows[0]?.enrichment?.contactEmail).toBe("press@guide.test");
    expect(sources.rows[0]?.enrichment?.outreachStatus).toBe("to_contact");
  });

  it("still saves scraped contacts when DataForSEO authority fails", async () => {
    mocks.hasDataforseoAccess.mockResolvedValue(true);
    mocks.backlinksSummary.mockRejectedValue(new Error("UPSTREAM_UNAVAILABLE"));
    mocks.publicFetch.mockResolvedValueOnce(
      new Response('<a href="mailto:editor@blog.test">Email</a>', {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    const enriched = await enrichAiSource(
      {
        projectId: "project",
        domain: "blog.test",
        url: "https://blog.test/post",
        includeAuthority: true,
      },
      billing,
    );
    expect(enriched.contactEmail).toBe("editor@blog.test");
    expect(enriched.domainRank).toBeNull();
  });
});
