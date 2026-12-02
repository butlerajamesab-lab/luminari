import { create_rosetta_supabase_headers } from "./rosetta-supabase-auth";

// Rosetta owns selection. These are observations of the platform contract,
// never downstream engine selectors or certification receipts.
export const ROSETTA_CURRENT_TARGET_PATH = "/rest/v1/rpc/rosetta_current_target_v1";
const TIMEOUT_MS = 10_000;
const HASH = /^[a-f0-9]{64}$/i;

export type live_generation_target = {
  ruleset_version: unknown;
  ruleset_sha256: unknown;
  selected_at: unknown;
  identity_valid: unknown;
  engine_identity_valid: unknown;
  read_identity_valid: unknown;
  contract?: unknown;
  installed_ruleset_sha256?: unknown;
  read_contract_sha256?: unknown;
  read_contract_configured?: unknown;
  installed_read_contract_sha256?: unknown;
};

export type platform_target_read =
  | { ok: true; target: live_generation_target }
  | { ok: false; reason: string };

export function decode_rosetta_platform_target(payload: unknown): platform_target_read {
  // Never pick a "latest" row or first of multiple candidates.
  if (Array.isArray(payload) && payload.length !== 1) {
    return { ok: false, reason: "unexpected_target_cardinality" };
  }
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return { ok: false, reason: "unexpected_payload_shape" };
  }
  return { ok: true, target: row as live_generation_target };
}

/** Public platform doorway; no runtime schema, engine-specific RPC, or fallback. */
export async function read_rosetta_platform_current_target(): Promise<platform_target_read> {
  const base = process.env.ROSETTA_SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.ROSETTA_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base || !key) return { ok: false, reason: "platform_target_not_configured" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(base + ROSETTA_CURRENT_TARGET_PATH, {
      method: "GET",
      headers: create_rosetta_supabase_headers(key, { accept: "application/json" }),
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, reason: `http_${response.status}` };
    const decoded = decode_rosetta_platform_target(await response.json());
    if (!decoded.ok) return decoded;
    try {
      observe_rosetta_platform_target(decoded.target);
    } catch {
      return { ok: false, reason: "rosetta_platform_target_identity_unattested" };
    }
    return decoded;
  } catch {
    return { ok: false, reason: controller.signal.aborted ? "platform_target_timeout" : "platform_target_read_failed" };
  } finally {
    clearTimeout(timeout);
  }
}

export type platform_target_observation = {
  authority: "observation_only";
  producer_identity: string;
  ruleset_sha256: string;
  installed_ruleset_sha256: string;
  read_contract_sha256: string;
  installed_read_contract_sha256: string;
  selected_at: string;
};

/** Validates observed identities only. Does NOT admit a release, a source,
 * an extraction, an assembly, or publication. The identity is opaque. */
export function observe_rosetta_platform_target(target: live_generation_target): platform_target_observation {
  const { ruleset_version, ruleset_sha256, installed_ruleset_sha256, read_contract_sha256, selected_at } = target;
  if (target.contract !== "rosetta-rule-runtime-target-v1"
    || target.identity_valid !== true || target.engine_identity_valid !== true || target.read_identity_valid !== true
    || target.read_contract_configured !== true
    || typeof ruleset_version !== "string" || !ruleset_version.trim()
    || typeof ruleset_sha256 !== "string" || !HASH.test(ruleset_sha256)
    || typeof installed_ruleset_sha256 !== "string" || !HASH.test(installed_ruleset_sha256)
    || installed_ruleset_sha256.toLowerCase() !== ruleset_sha256.toLowerCase()
    || typeof read_contract_sha256 !== "string" || !HASH.test(read_contract_sha256)
    || typeof target.installed_read_contract_sha256 !== "string" || !HASH.test(target.installed_read_contract_sha256)
    || target.installed_read_contract_sha256.toLowerCase() !== read_contract_sha256.toLowerCase()
    || typeof selected_at !== "string" || !Number.isFinite(Date.parse(selected_at))) {
    throw new Error("rosetta_platform_target_identity_unattested");
  }
  return {
    authority: "observation_only",
    producer_identity: ruleset_version,
    ruleset_sha256: ruleset_sha256.toLowerCase(),
    installed_ruleset_sha256: installed_ruleset_sha256.toLowerCase(),
    read_contract_sha256: read_contract_sha256.toLowerCase(),
    installed_read_contract_sha256: target.installed_read_contract_sha256.toLowerCase(),
    selected_at,
  };
}
