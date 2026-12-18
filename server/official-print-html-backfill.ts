/**
 * Backfill: keeps the original official HTML for prints Rosetta already holds
 * as flattened text (source_document_content, media_type text/html).
 *
 * For each stored print it fetches the official URL again and records the
 * original only if the fetched bytes hash to the print's stored
 * source_byte_hash: the same bytes the stored text came from. A page that has
 * changed since is reported ("bytes_changed") and never recorded under the
 * old print. LegiScan copies and the old New York fragment URLs are skipped:
 * they are not a print's own official page.
 */
import { createHash } from "node:crypto";

import { lossless_official_print_html, type official_print_html } from "./official-print-html-observation";

export type stored_html_print = {
  source_content_id: string;
  source_url: string;
  source_byte_hash: string;
};

export type backfill_outcome =
  | "recorded"
  | "replayed"
  | "would_record"
  | "skipped_not_official_page"
  | "bytes_changed"
  | "not_lossless"
  | "failed";

export type backfill_result = {
  source_content_id: string;
  host: string;
  outcome: backfill_outcome;
  detail: string | null;
};

export type backfill_dependencies = {
  fetch_bytes: (url: string) => Promise<{ bytes: Buffer; content_type: string | null } | null>;
  record: (input: {
    source_content_id: string;
    source_url: string;
    byte_sha256: string;
    html: official_print_html;
    fetched_at: string;
  }) => Promise<{ source_observation_id: string; replayed: boolean }>;
  now: () => Date;
};

const NOT_OFFICIAL_PAGE_HOSTS = new Set(["legiscan.com", "www.legiscan.com", "assembly.state.ny.us"]);

export function is_official_print_page(source_url: string): boolean {
  let url: URL;
  try {
    url = new URL(source_url);
  } catch {
    return false;
  }
  return url.protocol === "https:" && !NOT_OFFICIAL_PAGE_HOSTS.has(url.hostname.toLowerCase());
}

export async function backfill_official_print_html(
  print: stored_html_print,
  options: { write: boolean },
  dependencies: backfill_dependencies,
): Promise<backfill_result> {
  let host = "";
  try {
    host = new URL(print.source_url).hostname.toLowerCase();
  } catch {
    host = "";
  }
  const result: backfill_result = {
    source_content_id: print.source_content_id,
    host,
    outcome: "failed",
    detail: null,
  };
  if (!is_official_print_page(print.source_url)) {
    return { ...result, outcome: "skipped_not_official_page" };
  }
  try {
    const fetched_at = dependencies.now().toISOString();
    const fetched = await dependencies.fetch_bytes(print.source_url);
    if (!fetched) throw new Error("official_print_fetch_empty");
    const byte_sha256 = createHash("sha256").update(fetched.bytes).digest("hex");
    if (byte_sha256 !== print.source_byte_hash) {
      return { ...result, outcome: "bytes_changed", detail: byte_sha256 };
    }
    const lossless = lossless_official_print_html(fetched.bytes, fetched.content_type);
    if (!lossless.html) return { ...result, outcome: "not_lossless", detail: lossless.reason };
    if (!options.write) return { ...result, outcome: "would_record" };
    const receipt = await dependencies.record({
      source_content_id: print.source_content_id,
      source_url: print.source_url,
      byte_sha256,
      html: lossless.html,
      fetched_at,
    });
    return { ...result, outcome: receipt.replayed ? "replayed" : "recorded" };
  } catch (error) {
    return { ...result, detail: error instanceof Error ? error.message : String(error) };
  }
}
