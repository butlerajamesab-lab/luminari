import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  OFFICIAL_PRINT_PDF_MAX_BYTES,
  keepable_official_print_pdf,
  official_print_pdf_object_path,
  official_print_pdf_originals_enabled,
  record_official_print_pdf,
} from "./official-print-pdf-observation";

// A real print: New Mexico 2026 HB 92 as introduced, from Alexander's
// 2026-11-30 upload. Its underlines (new text) are drawn in the PDF and are
// lost in the extracted text.
const nm_bytes = readFileSync(new URL("./__fixtures__/new-mexico-2026-hb92-introduced.pdf", import.meta.url));
const nm_sha = createHash("sha256").update(nm_bytes).digest("hex");
const nm_path = `pdf/${nm_sha.slice(0, 2)}/${nm_sha}.pdf`;

const input = {
  source_content_id: "00000000-0000-4000-8000-000000000001",
  source_url: "https://www.nmlegis.gov/Sessions/26%20Regular/bills/house/HB0092.pdf",
  byte_sha256: nm_sha,
  pdf: { bytes: nm_bytes },
  fetched_at: "2026-12-22T12:00:00.000Z",
};

function receipt_response(overrides: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({
    contract: "rosetta-official-print-pdf-v1",
    source_observation_id: "11111111-1111-4111-8111-111111111111",
    byte_sha256: nm_sha,
    byte_length: nm_bytes.length,
    storage_object_path: nm_path,
    replayed: false,
    ...overrides,
  }), { status: 200 });
}

describe("which official PDFs are kept", () => {
  it("keeps a real official PDF and names it by its sha256", () => {
    expect(nm_bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(keepable_official_print_pdf(nm_bytes, "official")).toEqual({ pdf: { bytes: nm_bytes }, reason: null });
    expect(official_print_pdf_object_path(nm_sha)).toBe(nm_path);
  });

  it("does not keep a provider copy, a non-PDF, or a file over the bucket limit", () => {
    expect(keepable_official_print_pdf(nm_bytes, "provider_copy_fallback").reason)
      .toBe("official_print_pdf_not_official_source");
    expect(keepable_official_print_pdf(Buffer.from("<html></html>"), "official").reason)
      .toBe("official_print_pdf_not_pdf");
    const too_big = Buffer.alloc(OFFICIAL_PRINT_PDF_MAX_BYTES + 1);
    too_big.write("%PDF-");
    expect(keepable_official_print_pdf(too_big, "official").reason)
      .toBe("official_print_pdf_exceeds_bucket_limit");
  });

  it("refuses a name that is not a sha256", () => {
    expect(() => official_print_pdf_object_path("../x")).toThrow("official_print_pdf_hash_invalid");
  });
});

describe("recording the original PDF in Rosetta", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.ROSETTA_SUPABASE_URL = "https://rosetta.example.test";
    process.env.ROSETTA_SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it("is off unless the switch is exactly true", () => {
    delete process.env.OFFICIAL_PRINT_PDF_ORIGINALS_ENABLED;
    expect(official_print_pdf_originals_enabled()).toBe(false);
    process.env.OFFICIAL_PRINT_PDF_ORIGINALS_ENABLED = "1";
    expect(official_print_pdf_originals_enabled()).toBe(false);
    process.env.OFFICIAL_PRINT_PDF_ORIGINALS_ENABLED = "true";
    expect(official_print_pdf_originals_enabled()).toBe(true);
  });

  it("uploads the exact bytes under the hash name, then records hash and length", async () => {
    const fetch_mock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ Key: nm_path }), { status: 200 }))
      .mockResolvedValueOnce(receipt_response());
    const receipt = await record_official_print_pdf(input, { fetch: fetch_mock as unknown as typeof fetch });

    const [upload_url, upload_init] = fetch_mock.mock.calls[0];
    expect(upload_url).toBe(`https://rosetta.example.test/storage/v1/object/official-print-originals/${nm_path}`);
    expect(upload_init.method).toBe("POST");
    expect(new Headers(upload_init.headers).get("x-upsert")).toBe("false");
    expect(new Headers(upload_init.headers).get("content-type")).toBe("application/pdf");
    expect(Buffer.from(upload_init.body).equals(nm_bytes)).toBe(true);

    const [rpc_url, rpc_init] = fetch_mock.mock.calls[1];
    expect(rpc_url).toBe("https://rosetta.example.test/rest/v1/rpc/rosetta_record_official_print_pdf_v1");
    expect(JSON.parse(rpc_init.body)).toEqual({
      p_source_content_id: input.source_content_id,
      p_source_url: input.source_url,
      p_byte_sha256: nm_sha,
      p_byte_length: nm_bytes.length,
      p_fetched_at: input.fetched_at,
    });
    expect(receipt).toEqual({
      source_observation_id: "11111111-1111-4111-8111-111111111111",
      storage_object_path: nm_path,
      uploaded: true,
      replayed: false,
    });
  });

  it("treats an object already in the bucket as stored and still records", async () => {
    for (const duplicate of [
      new Response(JSON.stringify({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }), { status: 400 }),
      new Response("{}", { status: 409 }),
    ]) {
      const fetch_mock = vi.fn()
        .mockResolvedValueOnce(duplicate)
        .mockResolvedValueOnce(receipt_response({ replayed: true }));
      const receipt = await record_official_print_pdf(input, { fetch: fetch_mock as unknown as typeof fetch });
      expect(receipt.uploaded).toBe(false);
      expect(receipt.replayed).toBe(true);
      expect(fetch_mock).toHaveBeenCalledTimes(2);
    }
  });

  it("stops before any request when the bytes are not the hashed bytes", async () => {
    const fetch_mock = vi.fn();
    await expect(record_official_print_pdf(
      { ...input, pdf: { bytes: Buffer.concat([nm_bytes, Buffer.from([0])]) } },
      { fetch: fetch_mock as unknown as typeof fetch },
    )).rejects.toThrow("official_print_pdf_byte_hash_mismatch");
    expect(fetch_mock).not.toHaveBeenCalled();
  });

  it("fails when the upload fails, and does not record", async () => {
    const fetch_mock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: "404", error: "Bucket not found" }), { status: 400 }));
    await expect(record_official_print_pdf(input, { fetch: fetch_mock as unknown as typeof fetch }))
      .rejects.toThrow(/^official_print_pdf_upload_failed:400:/);
    expect(fetch_mock).toHaveBeenCalledTimes(1);
  });

  it("fails when Rosetta refuses the record or answers with another hash, length or name", async () => {
    const refused = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "22000", message: "official_print_byte_hash_mismatch" }), { status: 400 }));
    await expect(record_official_print_pdf(input, { fetch: refused as unknown as typeof fetch }))
      .rejects.toThrow(/^official_print_pdf_record_failed:400:/);

    for (const wrong of [{ byte_sha256: "0".repeat(64) }, { byte_length: 1 }, { storage_object_path: "pdf/00/other.pdf" }]) {
      const fetch_mock = vi.fn()
        .mockResolvedValueOnce(new Response("{}", { status: 200 }))
        .mockResolvedValueOnce(receipt_response(wrong));
      await expect(record_official_print_pdf(input, { fetch: fetch_mock as unknown as typeof fetch }))
        .rejects.toThrow("official_print_pdf_receipt_invalid");
    }
  });
});
