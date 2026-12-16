/**
 * Records the official GPO BILLS XML of a federal print in Rosetta as a
 * source observation (rosetta_private.source_document_observation, through
 * public.rosetta_record_source_observation_v1). It is never a second
 * source_document_content row, so the engine's current-row rule is untouched.
 *
 * The packages, their Rosetta prints and the sha256 of each file are pinned in
 * server/data/gpo-bills-xml-2026-12-16.json (fetched 2026-12-16; the 106
 * committee-reported prints held by federal_struck_text_unproven). A fetched
 * file is recorded only if its bytes hash to the pinned sha256, and Rosetta
 * checks the hash again on its side.
 */
import { createHash } from "node:crypto";

import pinned from "./data/gpo-bills-xml-2026-12-16.json";
import { create_rosetta_supabase_headers } from "./rosetta-supabase-auth";

export type gpo_package = {
  package_id: string;
  source_document_id: number;
  source_content_id: string;
  bytes: number;
  byte_sha256: string;
};

export const GPO_BILLS_XML_PACKAGES: gpo_package[] = pinned.packages;

export function gpo_bills_xml_url(package_id: string): string {
  if (!/^[0-9]{3}[a-z]+[0-9]+[a-z]+$/.test(package_id)) {
    throw new Error(`gpo_package_id_invalid:${package_id}`);
  }
  return `https://www.govinfo.gov/content/pkg/BILLS-${package_id}/xml/BILLS-${package_id}.xml`;
}

export type gpo_observation_outcome = "recorded" | "replayed" | "would_record" | "failed";

export type gpo_observation_result = {
  package_id: string;
  source_document_id: number;
  outcome: gpo_observation_outcome;
  byte_sha256: string | null;
  source_observation_id: string | null;
  detail: string | null;
};

export type gpo_observation_dependencies = {
  fetch_bytes: (url: string) => Promise<Uint8Array>;
  record: (input: {
    source_document_id: number;
    package_id: string;
    source_url: string;
    observed_text: string;
    byte_sha256: string;
    fetched_at: string;
  }) => Promise<{ source_observation_id: string; replayed: boolean }>;
  now: () => Date;
};

export async function record_gpo_bills_xml(
  entry: gpo_package,
  options: { write: boolean },
  dependencies: gpo_observation_dependencies = live_dependencies,
): Promise<gpo_observation_result> {
  const result: gpo_observation_result = {
    package_id: entry.package_id,
    source_document_id: entry.source_document_id,
    outcome: "failed",
    byte_sha256: null,
    source_observation_id: null,
    detail: null,
  };
  try {
    const source_url = gpo_bills_xml_url(entry.package_id);
    const fetched_at = dependencies.now().toISOString();
    const bytes = await dependencies.fetch_bytes(source_url);
    const byte_sha256 = createHash("sha256").update(bytes).digest("hex");
    result.byte_sha256 = byte_sha256;
    if (byte_sha256 !== entry.byte_sha256) {
      throw new Error(`gpo_bytes_differ_from_pinned:${entry.byte_sha256}:${byte_sha256}`);
    }
    // Throws on anything that is not UTF-8, so the stored text is the bytes.
    const observed_text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!options.write) return { ...result, outcome: "would_record" };
    const receipt = await dependencies.record({
      source_document_id: entry.source_document_id,
      package_id: entry.package_id,
      source_url,
      observed_text,
      byte_sha256,
      fetched_at,
    });
    return {
      ...result,
      outcome: receipt.replayed ? "replayed" : "recorded",
      source_observation_id: receipt.source_observation_id,
    };
  } catch (error) {
    return { ...result, detail: error instanceof Error ? error.message : String(error) };
  }
}

function required_environment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing_environment:${name}`);
  return value;
}

const live_dependencies: gpo_observation_dependencies = {
  async fetch_bytes(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`gpo_fetch_failed:${response.status}`);
    const media_type = response.headers.get("content-type") ?? "";
    if (!media_type.startsWith("application/xml") && !media_type.startsWith("text/xml")) {
      throw new Error(`gpo_fetch_not_xml:${media_type}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  },
  async record(input) {
    const base_url = required_environment("ROSETTA_SUPABASE_URL");
    const headers = create_rosetta_supabase_headers(
      required_environment("ROSETTA_SUPABASE_SERVICE_ROLE_KEY"),
      { accept: "application/json", "content-type": "application/json" },
    );
    const response = await fetch(`${base_url}/rest/v1/rpc/rosetta_record_source_observation_v1`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        p_source_document_id: input.source_document_id,
        p_observation_kind: "gpo_bills_xml",
        p_package_id: input.package_id,
        p_source_url: input.source_url,
        p_media_type: "application/xml",
        p_observed_text: input.observed_text,
        p_expected_byte_sha256: input.byte_sha256,
        p_fetched_at: input.fetched_at,
      }),
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`rosetta_record_source_observation_failed:${response.status}:${body.slice(0, 500)}`);
    }
    const receipt = JSON.parse(body) as { source_observation_id?: unknown; replayed?: unknown; byte_sha256?: unknown };
    if (typeof receipt.source_observation_id !== "string" || receipt.byte_sha256 !== input.byte_sha256) {
      throw new Error("rosetta_record_source_observation_receipt_invalid");
    }
    return { source_observation_id: receipt.source_observation_id, replayed: receipt.replayed === true };
  },
  now: () => new Date(),
};
