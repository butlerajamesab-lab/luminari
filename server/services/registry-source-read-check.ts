import { createHash } from "node:crypto";
import { query_with_diagnostics } from "../db";
import { download_corpus_storage_artifact } from "./corpus-storage-download";
import { REGISTRY_SOURCE_BUCKET, is_held_source } from "./resource-source-access";

/**
 * Reads one registry file the way the importer does, to prove the server can.
 * It writes nothing, and returns the file's size and fingerprint, never its
 * contents or a link.
 */
export async function check_registry_source_read(object_name: string) {
  if (is_held_source(object_name)) return { status: "held" as const };
  const { rows } = await query_with_diagnostics<{ byte_size: number; content_sha256: string | null }>(
    `select byte_size,content_sha256 from public.luminari_corpus_source_artifact_v1
      where bucket_id=$1 and object_name=$2 and storage_state='active'
      order by storage_updated_at desc limit 1`,
    [REGISTRY_SOURCE_BUCKET, object_name],
    { label: "registry_source_read_check", pool_acquire_timeout_ms: 1_000, query_timeout_ms: 5_000 },
  );
  if (!rows[0]) return { status: "not_registered" as const };
  try {
    const bytes = await download_corpus_storage_artifact({
      bucket_id: REGISTRY_SOURCE_BUCKET, object_name, byte_size: rows[0].byte_size,
    });
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return {
      status: "read" as const, byte_size: bytes.byteLength, sha256,
      matches_recorded_sha256: rows[0].content_sha256 ? rows[0].content_sha256 === sha256 : null,
    };
  } catch (error) {
    const reason = error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : "storage_read_failed";
    return { status: "failed" as const, reason };
  }
}
