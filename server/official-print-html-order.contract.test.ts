import fs from "node:fs";

import { describe, expect, it } from "vitest";

const pipeline = fs.readFileSync(
  new URL("./civic-genome-legislative-version-pipeline.ts", import.meta.url),
  "utf8",
);

describe("original official HTML is recorded before the fenced Genome receipt write", () => {
  // Dec 19 2026: 23 official prints (FL, SC, VA, AZ, NJ) were stored in
  // Rosetta but lost their original HTML, because record_source_ingested hit
  // the Genome receipt fence and threw before the original was recorded.
  it("calls record_official_print_html before record_source_ingested in the version job", () => {
    const record_original = pipeline.indexOf(
      "await record_official_print_html({\n      source_content_id: content.source_content_id,",
    );
    const record_ingested = pipeline.indexOf(
      "await record_source_ingested(\n    bill_version_id,",
    );
    expect(record_original).toBeGreaterThan(0);
    expect(record_ingested).toBeGreaterThan(0);
    expect(record_original).toBeLessThan(record_ingested);
  });

  it("records the original only after Rosetta content and authority are registered", () => {
    const register_authority = pipeline.indexOf(
      "await register_rosetta_docket_operational_authority(content, source, authority);",
    );
    const record_original = pipeline.indexOf(
      "await record_official_print_html({\n      source_content_id: content.source_content_id,",
    );
    expect(register_authority).toBeGreaterThan(0);
    expect(register_authority).toBeLessThan(record_original);
  });
});
