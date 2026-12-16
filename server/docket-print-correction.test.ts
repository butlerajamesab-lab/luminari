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

vi.mock("./civic-genome-rosetta-ingestion-driver", () => ({ RECORD_INGESTION_SQL: "" }));
vi.mock("./db", () => ({ query_with_diagnostics: vi.fn() }));
vi.mock("./civic-genome-legislative-version-pipeline", () => ({
  ensure_rosetta_source_document: vi.fn(),
  extract_version_source: vi.fn(),
  list_rosetta_source_contents: vi.fn(),
  load_version: vi.fn(),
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
  source_byte_hash: null,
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
  receipt_json: Record<string, unknown> = {},
): print_correction_dependencies & {
  registered: extracted_legislative_source[];
  recorded: string[];
} {
  const registered: extracted_legislative_source[] = [];
  const recorded: string[] = [];
  return {
    registered,
    recorded,
    load_version: async () => ({ source_url, receipt_json } as legislative_version_row),
    ensure_source_document: async () => 435,
    list_contents: async () => contents,
    extract: async () => NEW_SOURCE,
    register: async (_id, source) => {
      registered.push(source);
      return { source_content_id: "new-content-id" } as rosetta_source_content_receipt;
    },
    record: async (_v, _d, _s, content) => {
      recorded.push(content.source_content_id);
    },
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

  const NEW_ROW: stored_source_content = {
    source_content_id: "new-content-id",
    source_version: NEW_VERSION,
    source_content_hash: "new-text-hash",
    // Byte hash of the PDF Rosetta stored for A7215-B (source_document 435).
    source_byte_hash: "299f7198686f4d6b04257379cf3a458de8c827d9fab25093c77b03bee298f7e5",
    corrects_source_content_id: OLD_ROW.source_content_id,
  };

  it("does nothing once Rosetta and Lighthouse both hold the print's own row", async () => {
    const deps = dependencies([OLD_ROW, NEW_ROW], A7215B_URL, { source_version: NEW_VERSION });
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("already_corrected");
    expect(deps.registered).toHaveLength(0);
    expect(deps.recorded).toHaveLength(0);
  });

  it("records a print Rosetta holds but Lighthouse has not recorded (Dec 16 A7215 run)", async () => {
    const deps = dependencies([OLD_ROW, NEW_ROW], A7215B_URL, {
      source_version: OLD_ROW.source_version,
    });
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("corrected");
    expect(result.detail).toBe("recorded_existing_rosetta_row");
    expect(deps.recorded).toEqual(["new-content-id"]);
  });

  it("replays with the stored PDF's byte hash, since NY regenerates the PDF per request", async () => {
    // Fetched bytes (136d7daf...) differ from the stored PDF (299f7198...)
    // while the text is the same: Rosetta would refuse a replay carrying
    // the new byte hash with source_version_content_conflict (Dec 16 run).
    const deps = dependencies([OLD_ROW, NEW_ROW], A7215B_URL, {
      source_version: OLD_ROW.source_version,
    });
    await correct_print_source("v-1", { write: true }, deps);
    expect(deps.registered).toHaveLength(1);
    expect(deps.registered[0].source_byte_hash).toBe(NEW_ROW.source_byte_hash);
    expect(deps.registered[0].source_content_hash).toBe(NEW_SOURCE.source_content_hash);
  });

  it("does not replay when the fetched text differs from the stored row", async () => {
    const deps = dependencies([OLD_ROW, { ...NEW_ROW, source_content_hash: "changed" }], A7215B_URL, {
      source_version: OLD_ROW.source_version,
    });
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("failed");
    expect(result.detail).toBe("docket_print_correction_stored_text_differs");
    expect(deps.registered).toHaveLength(0);
  });

  it("stops if Rosetta's replay returns a different row", async () => {
    const deps = dependencies([OLD_ROW, { ...NEW_ROW, source_content_id: "other-row" }], A7215B_URL, {
      source_version: OLD_ROW.source_version,
    });
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("failed");
    expect(result.detail).toBe("docket_print_correction_replay_identity_mismatch");
    expect(deps.recorded).toHaveLength(0);
  });

  it("leaves a print with no Rosetta text alone unless asked to register it", async () => {
    const deps = dependencies([]);
    const result = await correct_print_source("v-1", { write: true }, deps);
    expect(result.outcome).toBe("no_stored_row");
    expect(deps.registered).toHaveLength(0);
  });

  it("registers a print with no Rosetta text, as itself, with --register-missing", async () => {
    const dry = dependencies([]);
    expect((await correct_print_source("v-1", { write: false, register_missing: true }, dry)).outcome)
      .toBe("would_register");
    expect(dry.registered).toHaveLength(0);

    const deps = dependencies([]);
    const result = await correct_print_source("v-1", { write: true, register_missing: true }, deps);
    expect(result.outcome).toBe("registered");
    expect(deps.registered).toEqual([NEW_SOURCE]);
    expect(deps.registered[0].source_metadata).not.toHaveProperty("corrects_source_content_id");
    expect(deps.recorded).toEqual(["new-content-id"]);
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
