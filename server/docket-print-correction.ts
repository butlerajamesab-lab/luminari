/**
 * Re-fetch a bill print that was stored from the wrong source, and register
 * the right text as a correction of the stored row.
 *
 * New York prints were fetched from one Assembly page whose URL names the
 * print only in its #fragment, which is never sent. Every print got the
 * latest print's page (luminari PR 962 fixed the fetch for new prints).
 * The prints already in Rosetta need their own text.
 *
 * Rosetta's rule (Rosetta lane, 2026-12-16): a content row stays current
 * unless another row names it in source_metadata.corrects_source_content_id.
 * So the new row names the old one and the reason. Nothing is deleted or
 * overwritten: the old row and every result keyed to it stay stored.
 *
 * A print is corrected only when:
 * - it is a New York print with its own official PDF (the PR 962 fetch),
 * - the new text names this print ("A. 7215--B"), checked in extraction,
 * - Rosetta holds exactly one current row for it, from another extractor.
 * Anything else is reported and left alone.
 */
import {
  ensure_rosetta_source_document,
  extract_version_source,
  list_rosetta_source_contents,
  load_version,
  register_rosetta_source_content,
  type extracted_legislative_source,
  type legislative_version_row,
  type rosetta_source_content_receipt,
  type stored_source_content,
} from "./civic-genome-legislative-version-pipeline";
import { RECORD_INGESTION_SQL } from "./civic-genome-rosetta-ingestion-driver";
import { query_with_diagnostics } from "./db";
import { new_york_print_from_source_url } from "./new-york-legislative-source";

export const NY_SHARED_PAGE_CORRECTION_REASON = "ny_shared_page_fetch_fragment_url";

export type print_correction_outcome =
  | "corrected"
  | "would_correct"
  | "already_corrected"
  | "not_new_york_print"
  | "no_stored_row"
  | "registered"
  | "would_register"
  | "several_current_rows"
  | "failed";

export type print_correction_result = {
  bill_version_id: string;
  outcome: print_correction_outcome;
  source_document_id: number | null;
  corrected_source_content_id: string | null;
  new_source_content_id: string | null;
  new_source_version: string | null;
  new_source_content_hash: string | null;
  detail: string | null;
};

export type print_correction_dependencies = {
  load_version: (bill_version_id: string) => Promise<legislative_version_row>;
  ensure_source_document: (version: legislative_version_row) => Promise<number>;
  list_contents: (source_document_id: number) => Promise<stored_source_content[]>;
  extract: (version: legislative_version_row) => Promise<extracted_legislative_source>;
  register: (
    source_document_id: number,
    source: extracted_legislative_source,
  ) => Promise<rosetta_source_content_receipt>;
  record: (
    bill_version_id: string,
    source_document_id: number,
    source: extracted_legislative_source,
    content: rosetta_source_content_receipt,
  ) => Promise<void>;
};

export const live_print_correction_dependencies: print_correction_dependencies = {
  load_version,
  ensure_source_document: ensure_rosetta_source_document,
  list_contents: list_rosetta_source_contents,
  extract: version => extract_version_source(version, null),
  register: register_rosetta_source_content,
  // The live ingestion driver's own record: Lighthouse keeps the version's
  // source receipt, and Rosetta-derived keys (rosetta_*) stay out of it
  // (trigger zz_civic_genome_block_bill_version_rosetta_receipt_v1).
  record: async (bill_version_id, source_document_id, source, content) => {
    await query_with_diagnostics(RECORD_INGESTION_SQL, [
      bill_version_id,
      source_document_id,
      source.source_version,
      source.source_url,
      source.source_content_hash,
      source.source_byte_hash,
      source.extractor_version,
      content.contract,
      content.replayed,
      content.registered_at,
    ], {
      label: "docket_print_correction_record",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 10_000,
    });
  },
};

/** Rows no other row corrects: the ones Rosetta's feed treats as current. */
export function current_source_contents(
  contents: stored_source_content[],
): stored_source_content[] {
  const corrected = new Set(
    contents
      .map(content => content.corrects_source_content_id)
      .filter((id): id is string => id !== null),
  );
  return contents.filter(content => !corrected.has(content.source_content_id));
}

export async function correct_print_source(
  bill_version_id: string,
  options: { write: boolean; register_missing?: boolean },
  dependencies: print_correction_dependencies = live_print_correction_dependencies,
): Promise<print_correction_result> {
  const result: print_correction_result = {
    bill_version_id,
    outcome: "failed",
    source_document_id: null,
    corrected_source_content_id: null,
    new_source_content_id: null,
    new_source_version: null,
    new_source_content_hash: null,
    detail: null,
  };
  try {
    const version = await dependencies.load_version(bill_version_id);
    if (!new_york_print_from_source_url(version.source_url)) {
      return { ...result, outcome: "not_new_york_print" };
    }
    const source_document_id = await dependencies.ensure_source_document(version);
    result.source_document_id = source_document_id;

    const contents = await dependencies.list_contents(source_document_id);
    if (contents.length === 0 && !options.register_missing) {
      return { ...result, outcome: "no_stored_row" };
    }

    const source = await dependencies.extract(version);
    result.new_source_version = source.source_version;
    result.new_source_content_hash = source.source_content_hash;

    if (contents.length === 0) {
      // Rosetta holds a document for this print but no text at all (16 NY
      // prints, 2026-12-16), while Lighthouse's receipt still names the
      // shared-page text. There is no row to correct: register the print's
      // own text, which passed the identity check in extraction, and record
      // it. Only with --register-missing.
      if (!options.write) return { ...result, outcome: "would_register" };
      const content = await dependencies.register(source_document_id, source);
      await dependencies.record(bill_version_id, source_document_id, source, content);
      return {
        ...result,
        outcome: "registered",
        new_source_content_id: content.source_content_id,
      };
    }

    const same_version = contents.find(
      content => content.source_version === source.source_version,
    );
    if (same_version) {
      // Rosetta already holds this print's own row. If Lighthouse's receipt
      // does not name it yet (a run stopped between the two writes), replay
      // the registration and record it; otherwise there is nothing to do.
      const recorded_version = (version.receipt_json as Record<string, unknown> | null)
        ?.source_version;
      if (options.write && recorded_version !== source.source_version) {
        // Only replay the exact text Rosetta stored. (Rosetta is unique on
        // document + source_version and refuses a differing replay with
        // source_version_content_conflict; this stops before calling it.)
        if (same_version.source_content_hash !== source.source_content_hash) {
          throw new Error("docket_print_correction_stored_text_differs");
        }
        // Rosetta matches a replay on identity (document, version, URL,
        // hashes, media type) and returns the stored row unchanged. The
        // official NY PDF is generated anew on every request (A7215-B gave
        // three different byte hashes in three fetches on 2026-12-16, same
        // text), so the replay carries the byte hash of the PDF Rosetta
        // stored; Rosetta still checks the text hash and every other field.
        const replay: extracted_legislative_source = {
          ...source,
          source_byte_hash: same_version.source_byte_hash ?? source.source_byte_hash,
        };
        const content = await dependencies.register(source_document_id, replay);
        if (content.source_content_id !== same_version.source_content_id) {
          throw new Error("docket_print_correction_replay_identity_mismatch");
        }
        await dependencies.record(bill_version_id, source_document_id, replay, content);
        return {
          ...result,
          outcome: "corrected",
          new_source_content_id: content.source_content_id,
          corrected_source_content_id: same_version.corrects_source_content_id,
          detail: "recorded_existing_rosetta_row",
        };
      }
      return {
        ...result,
        outcome: "already_corrected",
        new_source_content_id: same_version.source_content_id,
        corrected_source_content_id: same_version.corrects_source_content_id,
      };
    }

    const current = current_source_contents(contents);
    if (current.length !== 1) {
      return {
        ...result,
        outcome: "several_current_rows",
        detail: `current_rows:${current.length}`,
      };
    }
    const corrected = current[0];
    result.corrected_source_content_id = corrected.source_content_id;

    const correction: extracted_legislative_source = {
      ...source,
      source_metadata: {
        ...source.source_metadata,
        corrects_source_content_id: corrected.source_content_id,
        corrects_source_version: corrected.source_version,
        corrects_source_content_hash: corrected.source_content_hash,
        corrects_reason: NY_SHARED_PAGE_CORRECTION_REASON,
      },
    };
    if (!options.write) return { ...result, outcome: "would_correct" };

    const content = await dependencies.register(source_document_id, correction);
    await dependencies.record(bill_version_id, source_document_id, correction, content);
    return {
      ...result,
      outcome: "corrected",
      new_source_content_id: content.source_content_id,
    };
  } catch (error) {
    return {
      ...result,
      outcome: "failed",
      detail: error instanceof Error ? error.message.slice(0, 300) : "unknown",
    };
  }
}
