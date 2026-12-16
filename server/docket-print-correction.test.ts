import { describe, expect, it, vi } from "vitest";
import {
  NY_SHARED_PAGE_CORRECTION_REASON,
  correct_print_source,
  current_source_contents,
  type print_correction_dependencies,
} from "./docket-print-correction";
import type {
  extracted_legislative_source,
  legislative_version_row,
  rosetta_source_content_receipt,
  stored_source_content,
} from "./civic-genome-legislative-version-pipeline";

vi.mock("./civic-genome-legislative-version-pipeline", () => ({
  ensure_rosetta_source_document: vi.fn(),
  extract_version_source: vi.fn(),
  list_rosetta_source_contents: vi.fn(),
  load_version: vi.fn(),
  record_source_ingested: vi.fn(),
  register_rosetta_source_content: vi.fn(),
}));

// Real identities: NY A07215-B (Docket text:2012612:3451994), stored in
// Rosetta as source_document 435 / content 110c4153-..., whose text is the
// shared Assembly page (hash 6f53d447...). The official A7215B print PDF
// fetched 2026-12-16 has sha256 136d7daf....
const A7215B_URL =
  "https://assembly.state.ny.us/leg/?default_fld=&bn=A07215&term=2025&Summary=Y&Actions=Y&Text=Y&Committee%26nbspVotes=Y&Floor%26nbspVotes=Y#A07215B";
const OLD_ROW: stored_source_content = {
  source_content_id: "110c4153-43ba-4b64-9fac-16020d4dacc2",
  source_version: "legiscan_text:3451994:Amended:official-legislative-version-html-strip-v1",
  source_content_hash: "6f53d447fa",
  corrects_source_content_id: null,
};
const NEW_VERSION = "legiscan_text:3451994:Amended:ny-official-print-pdf-v1+pdf";
const NEW_SOURCE: extracted_legislative_source = {
  source_text: "A. 7215--B ...",
  source_content_hash: "new-text-hash",
  source_byte_hash: "136d7daf3c7b4f0ff6b2ac0b9c9843c9d5740fc0e9e28c1a92fa0257d49ccbcc",
  source_url: "https://legislation.nysenate.gov/pdf/bills/2025/A7215B",
  source_version: NEW_VERSION,
  media_type: "application/pdf",
  provider_hash: "5e71a1423e1cd08dfa15958089057dac",
  extractor_version: "ny-official-print-pdf-v1+pdf",
  source_metadata: { docket_source_document_key: "text:2012612:3451994" },
};

function dependencies(
  contents: stored_source_content[],
  source_url = A7215B_URL,
): print_correction_dependencies & { registered: extracted_legislative_source[] } {
  const registered: extracted_legislative_source[] = [];
  return {
    registered,
    load_version: async () => ({ source_url } as legislative_version_row),
    ensure_source_document: async () => 435,
    list_contents: async () => contents,
    extract: async () => NEW_SOURCE,
    register: async (_id, source) => {
      registered.push(source);
      return { source_content_id: "new-content-id" } as rosetta_source_content_receipt;
    },
    record: async () => undefined,
  };
}

describe("correct_print_source", () => {
  it("dry run names the stored row it would correct and writes nothing", async () => {
    const deps = dependencies([OLD_ROW]);
    const result = await correct_print_source("v-1", { write: false }, deps);
    expect(result.outcome).toBe("would_correct");
    expect(result.corrected_source_content_id).toBe(OLD_ROW.source_content_id);
    expect(deps.registered).toHaveLength(0);
  });

  it("registers the print as a correction of the stored row", async () => {
    const deps = dependencies([OLD_ROW]);
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("corrected");
    expect(result.new_source_content_id).toBe("new-content-id");
    expect(deps.registered[0].source_metadata).toMatchObject({
      docket_source_document_key: "text:2012612:3451994",
      corrects_source_content_id: OLD_ROW.source_content_id,
      corrects_source_version: OLD_ROW.source_version,
      corrects_reason: NY_SHARED_PAGE_CORRECTION_REASON,
    });
  });

  it("is a replay once the print's own row exists", async () => {
    const deps = dependencies([
      OLD_ROW,
      {
        source_content_id: "new-content-id",
        source_version: NEW_VERSION,
        source_content_hash: "new-text-hash",
        corrects_source_content_id: OLD_ROW.source_content_id,
      },
    ]);
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("already_corrected");
    expect(deps.registered).toHaveLength(0);
  });

  it("leaves a print alone when Rosetta holds two current rows", async () => {
    const deps = dependencies([
      OLD_ROW,
      { ...OLD_ROW, source_content_id: "other", source_version: "other-extractor" },
    ]);
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("several_current_rows");
    expect(deps.registered).toHaveLength(0);
  });

  it("touches only New York prints", async () => {
    const deps = dependencies([OLD_ROW], "https://leg.colorado.gov/bills/hb25-1069");
    expect((await correct_print_source("v-1", { write: true }, deps)).outcome)
      .toBe("not_new_york_print");
  });

  it("reports an identity refusal as a failure without writing", async () => {
    const deps = dependencies([OLD_ROW]);
    deps.extract = async () => {
      throw new Error("legislative_version_print_identity_mismatch:A. 7215--B:A. 7215--A");
    };
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("failed");
    expect(result.detail).toContain("print_identity_mismatch");
    expect(deps.registered).toHaveLength(0);
  });
});

describe("current_source_contents", () => {
  it("drops rows another row corrects", () => {
    expect(current_source_contents([
      OLD_ROW,
      { ...OLD_ROW, source_content_id: "n", corrects_source_content_id: OLD_ROW.source_content_id },
    ]).map(row => row.source_content_id)).toEqual(["n"]);
  });
});
