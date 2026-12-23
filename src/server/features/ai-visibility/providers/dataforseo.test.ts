import { beforeEach, describe, expect, it, vi } from "vitest";
import { customer } from "../services/aiVisibilityTestFixtures";
import { modelSearch } from "./dataforseo";

const llmResponse =
  vi.fn<(input: Record<string, unknown>) => Promise<{ items: never[] }>>();

vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({ aiSearch: { llmResponse } }),
  fetchAiTrackingTaskResult: vi.fn(),
}));

vi.mock("@/server/lib/dataforseo/llm-models", () => ({
  resolveLatestLlmModelName: async () => "claude-sonnet-5",
}));

describe("modelSearch webSearchCountryCode", () => {
  beforeEach(() => {
    llmResponse.mockResolvedValue({ items: [] });
  });

  it("sends supported country codes and omits unsupported ones for Claude", async () => {
    const askUs = await modelSearch(customer, 2840, "claude");
    await askUs("Best rank tracker?", () => false);

    const askEe = await modelSearch(customer, 2233, "claude");
    await askEe("Parim SEO tööriist?", () => false);

    const usCall = llmResponse.mock.calls[0]?.[0];
    const eeCall = llmResponse.mock.calls[1]?.[0];
    expect(usCall).toMatchObject({
      modelSlug: "claude",
      webSearch: true,
      webSearchCountryCode: "US",
    });
    expect(eeCall).toMatchObject({
      modelSlug: "claude",
      webSearch: true,
    });
    expect(eeCall).not.toHaveProperty("webSearchCountryCode");
  });
});
