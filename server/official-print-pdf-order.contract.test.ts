import fs from "node:fs";

import { describe, expect, it } from "vitest";

const pipeline = fs.readFileSync(
  new URL("./civic-genome-legislative-version-pipeline.ts", import.meta.url),
  "utf8",
);
const driver = fs.readFileSync(
  new URL("./civic-genome-rosetta-ingestion-driver.ts", import.meta.url),
  "utf8",
);

describe("original official PDF follows the same order rules as the original HTML", () => {
  const record_pdf = "await record_official_print_pdf({\n      source_content_id: content.source_content_id,";

  it("is recorded before record_source_ingested and after content and authority are registered", () => {
    const register_authority = pipeline.indexOf(
      "await register_rosetta_docket_operational_authority(content, source, authority);",
    );
    const record_original = pipeline.indexOf(record_pdf);
    const record_ingested = pipeline.indexOf("await record_source_ingested(\n    bill_version_id,");
    expect(register_authority).toBeGreaterThan(0);
    expect(record_original).toBeGreaterThan(register_authority);
    expect(record_ingested).toBeGreaterThan(record_original);
  });

  it("is recorded before record_ingestion in the ingestion driver", () => {
    const record_original = driver.indexOf(record_pdf);
    const record_ingestion = driver.indexOf("await record_ingestion(job, source_document_id, source, content);");
    expect(record_original).toBeGreaterThan(0);
    expect(record_ingestion).toBeGreaterThan(record_original);
  });

  it("is behind the switch at every call", () => {
    const calls = (text: string) => text.split("await record_official_print_pdf({").length - 1;
    const guarded = (text: string) =>
      text.split("if (source.official_pdf && official_print_pdf_originals_enabled()) {\n    await record_official_print_pdf({").length - 1;
    expect(calls(pipeline)).toBe(2);
    expect(guarded(pipeline)).toBe(2);
    expect(calls(driver)).toBe(1);
    expect(guarded(driver)).toBe(1);
  });

  it("keeps only the print's own official bytes", () => {
    expect(pipeline).toContain(
      "const official_pdf = is_pdf\n    ? keepable_official_print_pdf(official.bytes, source_fetch_mode).pdf\n    : null;",
    );
  });
});
