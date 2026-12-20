import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Oct 15 quarantine fence refuses any new or changed rosetta_* key on a
// Genome bill version's receipt_json and allows removal. Before this change the
// version worker wrote rosetta_source_content_id / rosetta_source_identity_hash
// on every ingest, so every new or changed print failed as
// civic_genome_bill_version_derivative_receipt_quarantined.
describe("record_source_ingested stays inside the Genome quarantine fence", () => {
  const pipeline = readFileSync(
    new URL("./civic-genome-legislative-version-pipeline.ts", import.meta.url),
    "utf8",
  );
  const start = pipeline.indexOf("export async function record_source_ingested(");
  const end = pipeline.indexOf("\n}\n", start);
  const body = pipeline.slice(start, end);

  it("never adds the two Rosetta source pointers", () => {
    expect(start).toBeGreaterThan(0);
    expect(body).not.toContain("'rosetta_source_content_id', $8");
    expect(body).not.toContain("'rosetta_source_identity_hash', $9");
  });

  it("keeps them only when identical, otherwise removes the stale pair", () => {
    expect(body).toContain("receipt_json->>'rosetta_source_content_id' = $8::text");
    expect(body).toContain("receipt_json->>'rosetta_source_identity_hash' = $9::text");
    expect(body).toContain(
      "receipt_json - 'rosetta_source_content_id' - 'rosetta_source_identity_hash'",
    );
  });

  it("still records the raw source evidence", () => {
    for (const key of ["'source_content_hash'", "'source_byte_hash'", "'source_document_id'"]) {
      expect(body).toContain(key);
    }
    expect(body).toContain("processing_state = 'source_ingested'");
  });
});
