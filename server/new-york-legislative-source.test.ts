import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  assert_new_york_print_identity,
  new_york_print_from_source_url,
} from "./new-york-legislative-source";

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

// Real stored Docket URLs for A07215 (2025 term), source_bill_id 2012612:
// three prints, one page. Live 2026-12-15 all three hold the B print.
const ASSEMBLY_PAGE =
  "https://assembly.state.ny.us/leg/?default_fld=&bn=A07215&term=2025&Summary=Y&Actions=Y&Text=Y&Committee%26nbspVotes=Y&Floor%26nbspVotes=Y";

// First lines of the official S9009-C print (pdftotext of
// https://legislation.nysenate.gov/pdf/bills/2025/S9009C, pinned in rosetta
// tests/acceptance/sources/NY_S9009C_p1-3.txt).
const S9009C_PRINT = readFileSync(
  new URL("./__fixtures__/ny-print-S9009C-header.txt", import.meta.url),
  "utf8",
);

describe("New York print URL", () => {
  it("names each stored print's own official PDF", () => {
    expect(new_york_print_from_source_url(`${ASSEMBLY_PAGE}#A07215`)?.pdf_url)
      .toBe("https://legislation.nysenate.gov/pdf/bills/2025/A7215");
    expect(new_york_print_from_source_url(`${ASSEMBLY_PAGE}#A07215A`)?.pdf_url)
      .toBe("https://legislation.nysenate.gov/pdf/bills/2025/A7215A");
    expect(new_york_print_from_source_url(`${ASSEMBLY_PAGE}#A07215B`)?.pdf_url)
      .toBe("https://legislation.nysenate.gov/pdf/bills/2025/A7215B");
  });

  it("never guesses a print", () => {
    // No fragment: the URL names no print.
    expect(new_york_print_from_source_url(ASSEMBLY_PAGE)).toBeNull();
    // Fragment names another bill.
    expect(new_york_print_from_source_url(`${ASSEMBLY_PAGE}#A07216B`)).toBeNull();
    // Not the Assembly site.
    expect(new_york_print_from_source_url(
      "https://leginfo.legislature.ca.gov/faces/billTextClient.xhtml?bill_id=202520260SB1211#96ENR",
    )).toBeNull();
    // No term.
    expect(new_york_print_from_source_url(
      "https://assembly.state.ny.us/leg/?bn=A07215&Text=Y#A07215B",
    )).toBeNull();
  });
});

describe("New York print identity", () => {
  const print = (fragment: string, bn: string) =>
    new_york_print_from_source_url(
      `https://assembly.state.ny.us/leg/?bn=${bn}&term=2025&Text=Y#${fragment}`,
    )!;

  it("accepts the print that names itself, for either house of a same-as bill", () => {
    expect(() => assert_new_york_print_identity(S9009C_PRINT, print("S09009C", "S09009"))).not.toThrow();
    expect(() => assert_new_york_print_identity(S9009C_PRINT, print("A10009C", "A10009"))).not.toThrow();
  });

  it("refuses a print that names a different print", () => {
    expect(() => assert_new_york_print_identity(S9009C_PRINT, print("S09009B", "S09009")))
      .toThrow("legislative_version_print_identity_mismatch:S. 9009--B:S. 9009--C");
    expect(() => assert_new_york_print_identity(S9009C_PRINT, print("S09009", "S09009")))
      .toThrow("legislative_version_print_identity_mismatch:S. 9009:S. 9009--C");
  });

  it("refuses text with no print designation for this bill", () => {
    expect(() => assert_new_york_print_identity(S9009C_PRINT, print("A07215B", "A07215")))
      .toThrow("legislative_version_print_identity_mismatch:A. 7215--B:none");
    // S. 9009 must not match S. 90091.
    expect(() => assert_new_york_print_identity("S. 90091--C", print("S09009C", "S09009")))
      .toThrow("legislative_version_print_identity_mismatch:S. 9009--C:none");
  });
});

describe("New York one-house print header (one-page prints have no running head)", () => {
  const print = (fragment: string, bn: string) =>
    new_york_print_from_source_url(
      `https://assembly.state.ny.us/leg/?bn=${bn}&term=2025&Text=Y#${fragment}`,
    )!;
  // Whole page 1 of the official S5053 print (one page; text from pdf-parse
  // 2.4.5 of https://legislation.nysenate.gov/pdf/bills/2025/S5053).
  const S5053_PRINT = readFileSync(
    new URL("./__fixtures__/ny-print-S5053-page1.txt", import.meta.url),
    "utf8",
  );
  // First 12 lines of the official S40-C print (same source and parser).
  const S40C_HEADER = readFileSync(
    new URL("./__fixtures__/ny-print-S40C-header.txt", import.meta.url),
    "utf8",
  );

  it("accepts the print its header names, original and amended", () => {
    expect(() => assert_new_york_print_identity(S5053_PRINT, print("S05053", "S05053"))).not.toThrow();
    expect(() => assert_new_york_print_identity(S40C_HEADER, print("S00040C", "S00040"))).not.toThrow();
  });

  it("refuses another print of the same bill", () => {
    expect(() => assert_new_york_print_identity(S5053_PRINT, print("S05053B", "S05053")))
      .toThrow("legislative_version_print_identity_mismatch:S. 5053--B:S. 5053");
    expect(() => assert_new_york_print_identity(S40C_HEADER, print("S00040", "S00040")))
      .toThrow("legislative_version_print_identity_mismatch:S. 40:S. 40--C");
  });

  it("refuses the other house and a longer number", () => {
    expect(() => assert_new_york_print_identity(S5053_PRINT, print("A05053", "A05053")))
      .toThrow("legislative_version_print_identity_mismatch:A. 5053:none");
    expect(() => assert_new_york_print_identity(S40C_HEADER, print("S00004C", "S00004")))
      .toThrow("legislative_version_print_identity_mismatch:S. 4--C:none");
  });
});

function ny_version(source: string, overrides: Record<string, unknown> = {}) {
  return {
    bill_version_id: "11111111-1111-4111-8111-111111111111",
    genome_bill_id: "22222222-2222-4222-8222-222222222222",
    source_document_key: "text:9009:3",
    source_bill_id: 9009,
    document_family: "text" as const,
    version_type: "other_text",
    provider_sequence: 4,
    stage_rank: 1,
    chamber: "S",
    predecessor_bill_version_id: null,
    base_bill_version_id: null,
    provider_document_id: "77",
    provider_document_type: "Amended",
    source_url:
      "https://assembly.state.ny.us/leg/?default_fld=&bn=S09009&term=2025&Summary=Y&Actions=Y&Text=Y#S09009C",
    provider_url: "https://legiscan.com/NY/text/S09009/id/77",
    provider_hash: createHash("md5").update(source).digest("hex"),
    provider_size: String(Buffer.byteLength(source)),
    provider_date: "2026-01-21",
    adopted: false,
    description: null,
    predecessor_source_document_key: null,
    base_source_document_key: null,
    latest_metadata: {},
    latest_observed_at: "2026-01-22T00:00:00.000Z",
    source_bill_number: "S 9009",
    source_bill_title: "Budget bill",
    state_code: "NY",
    official_url_shared_with_other_print: true,
    ...overrides,
  };
}

function html(text: string): string {
  return `<!doctype html><html><body><pre>${text}</pre></body></html>`;
}

function api_document(source: string) {
  return {
    doc_id: 77,
    doc: Buffer.from(source).toString("base64"),
    mime: "text/html",
    text_size: Buffer.byteLength(source),
    text_hash: createHash("md5").update(source).digest("hex"),
  };
}

beforeEach(() => {
  paid_gate_mock.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("version pipeline: print-specific source", () => {
  it("asks for the New York print's own PDF, never the shared Assembly page", async () => {
    const source = html(S9009C_PRINT);
    const fetch_mock = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetch_mock);
    get_bill_text_mock.mockResolvedValueOnce(api_document(source));

    const extracted = await extract_version_source(ny_version(source) as never);

    expect(fetch_mock).toHaveBeenCalledTimes(1);
    expect(fetch_mock.mock.calls[0]?.[0])
      .toBe("https://legislation.nysenate.gov/pdf/bills/2025/S9009C");
    expect(extracted.source_metadata).toMatchObject({
      source_fetch_mode: "provider_copy_fallback",
      provider_copy_hash_verified: true,
    });
    expect(extracted.source_text).toContain("S. 9009--C");
  });

  it("never registers a print under another print's label", async () => {
    const source = html(S9009C_PRINT);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")));
    get_bill_text_mock.mockResolvedValueOnce(api_document(source));

    await expect(extract_version_source(ny_version(source, {
      source_url:
        "https://assembly.state.ny.us/leg/?default_fld=&bn=S09009&term=2025&Text=Y#S09009B",
    }) as never)).rejects.toThrow(
      "legislative_version_print_identity_mismatch:S. 9009--B:S. 9009--C",
    );
  });

  it("skips an official URL that another print of the bill shares", async () => {
    // Real Docket shape: KY HB1 (26RS) Engrossed and Chaptered both point at
    // .../26RS/hb1/bill.pdf with different provider hashes.
    const source = html("Provider print of the engrossed bill. ".repeat(20));
    const fetch_mock = vi.fn();
    vi.stubGlobal("fetch", fetch_mock);
    get_bill_text_mock.mockResolvedValueOnce(api_document(source));

    const extracted = await extract_version_source(ny_version(source, {
      source_url: "https://apps.legislature.ky.gov/recorddocuments/bill/26RS/hb1/bill.pdf",
      provider_url: "https://legiscan.com/KY/text/HB1/id/77",
      state_code: "KY",
    }) as never);

    expect(fetch_mock).not.toHaveBeenCalled();
    expect(extracted.source_metadata).toMatchObject({
      source_fetch_mode: "provider_copy_fallback",
      official_fetch_error: "legislative_version_official_url_not_print_specific",
    });
  });

  it("stops, and fetches nothing paid, when a shared URL has no provider copy", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(extract_version_source(ny_version("x", {
      source_url: "https://apps.legislature.ky.gov/recorddocuments/bill/26RS/hb1/bill.pdf",
      provider_url: null,
      provider_hash: null,
      provider_size: null,
      state_code: "KY",
    }) as never)).rejects.toThrow("legislative_version_official_url_not_print_specific");
    expect(get_bill_text_mock).not.toHaveBeenCalled();
  });
});
