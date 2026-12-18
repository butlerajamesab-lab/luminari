/**
 * Keeps the ORIGINAL official HTML of a print beside its flattened text.
 *
 * The version worker flattens every HTML print to plain text, and that text is
 * what Rosetta reads. Flattening drops the marks that carry the law in an
 * amending bill: struck text (<strike>, <s>, line-through), inserted text
 * (<u>, underline, italics) and brackets. The original HTML keeps them.
 *
 * The original is recorded in Rosetta as a source observation
 * (rosetta_private.source_document_observation, kind official_print_html,
 * through public.rosetta_record_official_print_html_v1). It is never a second
 * source_document_content row. It is recorded only when the stored text,
 * encoded back in its charset, is byte-for-byte the fetched print, so its
 * sha256 equals the print's source_byte_hash; Rosetta checks that again.
 */
import { TextDecoder } from "node:util";

import { decode_legislative_html_bytes } from "./legislative-html-byte-decoder";
import { create_rosetta_supabase_headers } from "./rosetta-supabase-auth";

export type official_print_html = {
  observed_text: string;
  source_charset: "utf-8" | "windows-1252";
};

const WINDOWS_1252_EXTENSION: Readonly<Record<string, number>> = Object.freeze({
  "\u20AC": 0x80, "\u201A": 0x82, "\u0192": 0x83, "\u201E": 0x84,
  "\u2026": 0x85, "\u2020": 0x86, "\u2021": 0x87, "\u02C6": 0x88,
  "\u2030": 0x89, "\u0160": 0x8A, "\u2039": 0x8B, "\u0152": 0x8C,
  "\u017D": 0x8E, "\u2018": 0x91, "\u2019": 0x92, "\u201C": 0x93,
  "\u201D": 0x94, "\u2022": 0x95, "\u2013": 0x96, "\u2014": 0x97,
  "\u02DC": 0x98, "\u2122": 0x99, "\u0161": 0x9A, "\u203A": 0x9B,
  "\u0153": 0x9C, "\u017E": 0x9E, "\u0178": 0x9F,
});

function encode_windows_1252(text: string): Buffer | null {
  const out = Buffer.alloc(text.length);
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const code = character.charCodeAt(0);
    const extension = WINDOWS_1252_EXTENSION[character];
    if (extension !== undefined) out[index] = extension;
    // Postgres WIN1252 cannot hold the five unassigned bytes (they decode to
    // C1 controls), and no text can hold NUL: such a print is not recorded.
    else if (code === 0 || (code >= 0x80 && code <= 0x9F) || code > 0xFF) return null;
    else out[index] = code;
  }
  return out;
}

/**
 * The original HTML as text that encodes back to exactly these bytes, or
 * null with the reason when that cannot be proven.
 */
export function lossless_official_print_html(
  bytes: Buffer,
  content_type: string | null,
): { html: official_print_html | null; reason: string | null } {
  const decoding = decode_legislative_html_bytes(bytes, content_type);
  if (decoding.charset === "utf-8") {
    let observed_text: string;
    try {
      observed_text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return { html: null, reason: "official_print_html_not_utf8" };
    }
    if (observed_text.includes("\u0000")) return { html: null, reason: "official_print_html_contains_nul" };
    if (!Buffer.from(observed_text, "utf8").equals(bytes)) {
      return { html: null, reason: "official_print_html_not_lossless" };
    }
    return { html: { observed_text, source_charset: "utf-8" }, reason: null };
  }
  const encoded = encode_windows_1252(decoding.text);
  if (!encoded || !encoded.equals(bytes)) {
    return { html: null, reason: "official_print_html_not_lossless" };
  }
  return { html: { observed_text: decoding.text, source_charset: "windows-1252" }, reason: null };
}

export type official_print_html_receipt = {
  source_observation_id: string;
  replayed: boolean;
};

function required_environment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing_environment:${name}`);
  return value;
}

export async function record_official_print_html(input: {
  source_content_id: string;
  source_url: string;
  byte_sha256: string;
  html: official_print_html;
  fetched_at: string;
}): Promise<official_print_html_receipt> {
  const base_url = required_environment("ROSETTA_SUPABASE_URL");
  const headers = create_rosetta_supabase_headers(
    required_environment("ROSETTA_SUPABASE_SERVICE_ROLE_KEY"),
    { accept: "application/json", "content-type": "application/json" },
  );
  const response = await fetch(`${base_url}/rest/v1/rpc/rosetta_record_official_print_html_v1`, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      p_source_content_id: input.source_content_id,
      p_source_url: input.source_url,
      p_source_charset: input.html.source_charset,
      p_observed_text: input.html.observed_text,
      p_expected_byte_sha256: input.byte_sha256,
      p_fetched_at: input.fetched_at,
    }),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`official_print_html_record_failed:${response.status}:${body.slice(0, 300)}`);
  }
  const receipt = JSON.parse(body) as {
    source_observation_id?: unknown;
    byte_sha256?: unknown;
    replayed?: unknown;
  };
  if (typeof receipt.source_observation_id !== "string" || receipt.byte_sha256 !== input.byte_sha256) {
    throw new Error("official_print_html_receipt_invalid");
  }
  return { source_observation_id: receipt.source_observation_id, replayed: receipt.replayed === true };
}
