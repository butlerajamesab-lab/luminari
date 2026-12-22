/**
 * Keeps the ORIGINAL official PDF of a print beside its extracted text.
 *
 * The version worker turns every PDF print into plain text, and that text is
 * what Rosetta reads. Plain text drops the marks that carry the law in an
 * amending bill: underline, strike-through, bold and italics. The original
 * PDF keeps them (checked 2026-12-22 on real NM, OR and SD prints).
 *
 * The same rule as official-print-html-observation.ts, for PDFs. A PDF is
 * bytes, and PDFs are large, so the bytes go to Rosetta's private storage
 * bucket official-print-originals under a name that is their sha256, and the
 * record goes to the same observation table (kind official_print_pdf, through
 * public.rosetta_record_official_print_pdf_v1). Rosetta accepts the record
 * only when the hash is the stored print's source_byte_hash and the bucket
 * holds an object of that name and length.
 *
 * Off unless OFFICIAL_PRINT_PDF_ORIGINALS_ENABLED is "true", so this code can
 * be deployed before the Rosetta migration is applied, and turned off again.
 */
import { createHash } from "node:crypto";

import { create_rosetta_supabase_headers } from "./rosetta-supabase-auth";

export const OFFICIAL_PRINT_ORIGINALS_BUCKET = "official-print-originals";
// The bucket's own file size limit (Rosetta migration 20261222120000).
export const OFFICIAL_PRINT_PDF_MAX_BYTES = 52_428_800;

export type official_print_pdf = { bytes: Buffer };

export type official_print_pdf_receipt = {
  source_observation_id: string;
  storage_object_path: string;
  uploaded: boolean;
  replayed: boolean;
};

export function official_print_pdf_originals_enabled(): boolean {
  return process.env.OFFICIAL_PRINT_PDF_ORIGINALS_ENABLED === "true";
}

export function official_print_pdf_object_path(byte_sha256: string): string {
  if (!/^[0-9a-f]{64}$/.test(byte_sha256)) throw new Error("official_print_pdf_hash_invalid");
  return `pdf/${byte_sha256.slice(0, 2)}/${byte_sha256}.pdf`;
}

/**
 * The official PDF to keep, or null with the reason when it is not kept:
 * only bytes fetched from the official source, that are a PDF, and that the
 * bucket can hold.
 */
export function keepable_official_print_pdf(
  bytes: Buffer,
  source_fetch_mode: "official" | "provider_copy_fallback",
): { pdf: official_print_pdf | null; reason: string | null } {
  if (source_fetch_mode !== "official") return { pdf: null, reason: "official_print_pdf_not_official_source" };
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") return { pdf: null, reason: "official_print_pdf_not_pdf" };
  if (bytes.length > OFFICIAL_PRINT_PDF_MAX_BYTES) return { pdf: null, reason: "official_print_pdf_exceeds_bucket_limit" };
  return { pdf: { bytes }, reason: null };
}

function required_environment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing_environment:${name}`);
  return value;
}

function is_already_stored(status: number, body: string): boolean {
  // Supabase Storage answers a second upload of the same name with 409, or
  // with 400 and statusCode "409" / error "Duplicate" in the body.
  if (status === 409) return true;
  if (status !== 400) return false;
  try {
    const parsed = JSON.parse(body) as { statusCode?: unknown; error?: unknown };
    return String(parsed.statusCode) === "409" || parsed.error === "Duplicate";
  } catch {
    return false;
  }
}

export async function record_official_print_pdf(
  input: {
    source_content_id: string;
    source_url: string;
    byte_sha256: string;
    pdf: official_print_pdf;
    fetched_at: string;
  },
  dependencies: { fetch: typeof fetch } = { fetch },
): Promise<official_print_pdf_receipt> {
  const { bytes } = input.pdf;
  // The name is the hash, so the bytes sent must be the bytes hashed.
  if (createHash("sha256").update(bytes).digest("hex") !== input.byte_sha256) {
    throw new Error("official_print_pdf_byte_hash_mismatch");
  }
  const object_path = official_print_pdf_object_path(input.byte_sha256);
  const base_url = required_environment("ROSETTA_SUPABASE_URL");
  const service_key = required_environment("ROSETTA_SUPABASE_SERVICE_ROLE_KEY");

  const upload = await dependencies.fetch(
    `${base_url}/storage/v1/object/${OFFICIAL_PRINT_ORIGINALS_BUCKET}/${object_path}`,
    {
      method: "POST",
      headers: create_rosetta_supabase_headers(service_key, {
        "content-type": "application/pdf",
        "x-upsert": "false",
      }),
      signal: AbortSignal.timeout(120_000),
      body: new Uint8Array(bytes),
    },
  );
  const upload_body = await upload.text();
  const already_stored = !upload.ok && is_already_stored(upload.status, upload_body);
  if (!upload.ok && !already_stored) {
    throw new Error(`official_print_pdf_upload_failed:${upload.status}:${upload_body.slice(0, 300)}`);
  }

  const response = await dependencies.fetch(`${base_url}/rest/v1/rpc/rosetta_record_official_print_pdf_v1`, {
    method: "POST",
    headers: create_rosetta_supabase_headers(service_key, {
      accept: "application/json",
      "content-type": "application/json",
    }),
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      p_source_content_id: input.source_content_id,
      p_source_url: input.source_url,
      p_byte_sha256: input.byte_sha256,
      p_byte_length: bytes.length,
      p_fetched_at: input.fetched_at,
    }),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`official_print_pdf_record_failed:${response.status}:${body.slice(0, 300)}`);
  }
  const receipt = JSON.parse(body) as {
    source_observation_id?: unknown;
    byte_sha256?: unknown;
    byte_length?: unknown;
    storage_object_path?: unknown;
    replayed?: unknown;
  };
  if (
    typeof receipt.source_observation_id !== "string"
    || receipt.byte_sha256 !== input.byte_sha256
    || Number(receipt.byte_length) !== bytes.length
    || receipt.storage_object_path !== object_path
  ) {
    throw new Error("official_print_pdf_receipt_invalid");
  }
  return {
    source_observation_id: receipt.source_observation_id,
    storage_object_path: object_path,
    uploaded: !already_stored,
    replayed: receipt.replayed === true,
  };
}
