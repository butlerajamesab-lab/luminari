import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

const { get_amendment_mock, get_bill_text_mock, paid_gate_mock } = vi.hoisted(() => ({
  get_amendment_mock: vi.fn(),
  get_bill_text_mock: vi.fn(),
  paid_gate_mock: vi.fn(),
}));

vi.mock("./legiscan-paid-fallback-gate", async importOriginal => ({
  ...(await importOriginal<typeof import("./legiscan-paid-fallback-gate")>()),
  assert_paid_provider_fallback_allowed: paid_gate_mock,
}));

vi.mock("./services/legiscan", () => ({
  get_amendment: get_amendment_mock,
  get_bill_text: get_bill_text_mock,
}));

import { extract_version_source } from "./civic-genome-legislative-version-pipeline";

// Real responses captured 2026-12-19 (see virginia-legislative-source.test.ts).
const fixture = (name: string) =>
  readFileSync(new URL(`./__fixtures__/virginia/${name}`, import.meta.url));
const SITE = "https://lis.virginia.gov";
const FILE = "https://lis.blob.core.windows.net/files/1083923.HTML";
const PLACEHOLDER_KEY = "00000000-0000-0000-0000-000000000000";
const TEXT_ID = JSON.parse(fixture("HB343-20261-list.json").toString("utf8")).LegislationTextList
  .find((row: { DocumentCode: string }) => row.DocumentCode === "HB343").LegislationTextID as number;

function routed_fetch() {
  const routes: Record<string, Buffer> = {
    [`${SITE}/`]: fixture("index.html"),
    [`${SITE}/static/js/main.5703b961.chunk.js`]: Buffer.from(`x={WebAPIKey="${PLACEHOLDER_KEY}"}`),
    [`${SITE}/LegislationText/api/getlegislationtextlistasync/?legislationNumber=HB343&sessionCode=20261`]:
      fixture("HB343-20261-list.json"),
    [`${SITE}/LegislationText/api/GetLegislationTextByIDAsync?isPublic=true&legislationTextID=${TEXT_ID}`]:
      fixture("HB343-20261-detail.json"),
    [FILE]: fixture("1083923.HTML"),
  };
  return vi.fn(async (url: string) => {
    const body = routes[url];
    if (!body) return new Response("", { status: 404 });
    return new Response(body, {
      status: 200,
      headers: { "content-type": url.endsWith(".HTML") ? "text/html" : "application/json" },
    });
  });
}

function va_version(overrides: Record<string, unknown> = {}) {
  return {
    bill_version_id: "11111111-1111-4111-8111-111111111111",
    genome_bill_id: "22222222-2222-4222-8222-222222222222",
    source_document_key: "text:343:1",
    source_bill_id: 343,
    document_family: "text" as const,
    version_type: "introduced",
    provider_sequence: 1,
    stage_rank: 1,
    chamber: "H",
    predecessor_bill_version_id: null,
    base_bill_version_id: null,
    provider_document_id: "1",
    provider_document_type: "Introduced",
    source_url: `${SITE}/bill-details/20261/HB343/text/HB343`,
    provider_url: null,
    provider_hash: null,
    provider_size: null,
    provider_date: "2026-01-14",
    adopted: false,
    description: null,
    predecessor_source_document_key: null,
    base_source_document_key: null,
    latest_metadata: {},
    latest_observed_at: "2026-01-15T00:00:00.000Z",
    source_bill_number: "HB 343",
    source_bill_title: null,
    state_code: "VA",
    official_url_shared_with_other_print: false,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("version pipeline: Virginia print", () => {
  it("reads the print's official HTML file, not the script-only LIS page", async () => {
    const fetch_mock = routed_fetch();
    vi.stubGlobal("fetch", fetch_mock);

    const extracted = await extract_version_source(va_version() as never);

    expect(extracted.source_url).toBe(FILE);
    expect(extracted.media_type).toBe("text/html");
    expect(extracted.source_text).toContain("HOUSE BILL NO. 343");
    expect(extracted.source_metadata).toMatchObject({
      source_fetch_mode: "official",
      virginia_legislation_text_id: TEXT_ID,
      source_url_rewritten: true,
    });
    expect(fetch_mock.mock.calls.map(call => call[0])).not.toContain(`${SITE}/bill-details/20261/HB343/text/HB343`);
    expect(get_bill_text_mock).not.toHaveBeenCalled();
  });
});
