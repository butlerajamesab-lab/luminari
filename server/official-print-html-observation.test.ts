import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { lossless_official_print_html } from "./official-print-html-observation";
import { backfill_official_print_html, is_official_print_page } from "./official-print-html-backfill";

// A real print page: NY S09943 (amended), the HTML part of Alexander's
// 2026-12-18 upload, as LegiScan served it. It carries <s> struck text.
const ny_bytes = readFileSync(new URL("./__fixtures__/legiscan-ny-s09943-amended.html", import.meta.url));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

describe("original official HTML is kept only when it is the exact bytes", () => {
  it("keeps UTF-8 HTML byte for byte, marks included", () => {
    const { html, reason } = lossless_official_print_html(ny_bytes, "text/html; charset=utf-8");
    expect(reason).toBeNull();
    expect(html?.source_charset).toBe("utf-8");
    expect(Buffer.from(html!.observed_text, "utf8").equals(ny_bytes)).toBe(true);
    expect(html!.observed_text).toMatch(/<s>|<strike|line-through/);
  });

  it("keeps windows-1252 HTML when it encodes back to the same bytes", () => {
    // The same real page, re-encoded in windows-1252 with its charset declared.
    const text = ny_bytes.toString("utf8").replace("charset=UTF-8", "charset=windows-1252");
    const map: Record<string, number> = { "\u2018": 0x91, "\u2019": 0x92, "\u201C": 0x93, "\u201D": 0x94, "\u2013": 0x96, "\u2014": 0x97, "\u2022": 0x95, "\u2026": 0x85 };
    const cp1252 = Buffer.from([...text].map(c => map[c] ?? c.charCodeAt(0)));
    const { html } = lossless_official_print_html(cp1252, null);
    expect(html?.source_charset).toBe("windows-1252");
  });

  it("refuses bytes that do not survive the round trip", () => {
    const broken = Buffer.concat([ny_bytes, Buffer.from([0x81])]);
    const { html, reason } = lossless_official_print_html(broken, "text/html; charset=windows-1252");
    expect(html).toBeNull();
    expect(reason).toBe("official_print_html_not_lossless");
  });
});

describe("backfill of stored HTML prints", () => {
  const print = {
    source_content_id: "00000000-0000-4000-8000-000000000001",
    source_url: "https://pub.njleg.gov/Bills/2026/A3500/3462_I1.HTM",
    source_byte_hash: sha(ny_bytes),
  };
  const now = () => new Date("2026-12-18T10:00:00Z");

  it("skips LegiScan copies and the old New York fragment URLs", async () => {
    expect(is_official_print_page("https://legiscan.com/CA/text/AB929/id/3186729")).toBe(false);
    expect(is_official_print_page("https://www.legiscan.com/CA/text/AB929/id/3186729")).toBe(false);
    expect(is_official_print_page("https://assembly.state.ny.us/leg/?bn=S04325#S04325A")).toBe(false);
    const fetch_bytes = vi.fn();
    const result = await backfill_official_print_html(
      { ...print, source_url: "https://legiscan.com/CA/text/AB929/id/3186729" },
      { write: true },
      { fetch_bytes, record: vi.fn(), now },
    );
    expect(result.outcome).toBe("skipped_not_official_page");
    expect(fetch_bytes).not.toHaveBeenCalled();
  });

  it("never records a page whose bytes changed since the print was stored", async () => {
    const record = vi.fn();
    const result = await backfill_official_print_html(print, { write: true }, {
      fetch_bytes: async () => ({ bytes: Buffer.concat([ny_bytes, Buffer.from(" ")]), content_type: "text/html" }),
      record,
      now,
    });
    expect(result.outcome).toBe("bytes_changed");
    expect(record).not.toHaveBeenCalled();
  });

  it("dry run checks only; write records the exact bytes", async () => {
    const fetched = async () => ({ bytes: ny_bytes, content_type: "text/html; charset=utf-8" });
    const record = vi.fn(async () => ({ source_observation_id: "obs", replayed: false }));
    expect((await backfill_official_print_html(print, { write: false }, { fetch_bytes: fetched, record, now })).outcome)
      .toBe("would_record");
    expect(record).not.toHaveBeenCalled();
    const written = await backfill_official_print_html(print, { write: true }, { fetch_bytes: fetched, record, now });
    expect(written.outcome).toBe("recorded");
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      source_content_id: print.source_content_id,
      byte_sha256: print.source_byte_hash,
      fetched_at: "2026-12-18T10:00:00.000Z",
    }));
  });
});

describe("version worker keeps the original HTML", () => {
  const pipeline = readFileSync(new URL("./civic-genome-legislative-version-pipeline.ts", import.meta.url), "utf8");
  // Order changed 2026-12-19: the original is recorded once Rosetta holds the
  // flat text, BEFORE record_source_ingested, because that Genome write can be
  // refused by the receipt fence and the original was lost with it.
  it("records the original after the flat text is stored in Rosetta, before the Genome receipt and the fetch-only stop", () => {
    const stored = pipeline.indexOf("await register_rosetta_docket_operational_authority(content, source, authority);");
    const record = pipeline.indexOf("await record_official_print_html(", stored);
    const ingested = pipeline.indexOf("await record_source_ingested(\n    bill_version_id,", stored);
    const stop = pipeline.indexOf("throw new Error(LEGISLATIVE_VERSION_FETCH_ONLY_INGESTED_CODE)", stored);
    expect(stored).toBeGreaterThan(0);
    expect(record).toBeGreaterThan(stored);
    expect(ingested).toBeGreaterThan(record);
    expect(stop).toBeGreaterThan(ingested);
  });
  it("keeps it only for official HTML, never for a provider copy", () => {
    expect(pipeline).toMatch(/if \(source_fetch_mode === "official"\) \{\n\s+official_html = lossless_official_print_html\(official\.bytes, official\.content_type\)\.html;/);
  });
});
