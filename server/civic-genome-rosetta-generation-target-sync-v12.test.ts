import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  decode_rosetta_platform_target, observe_rosetta_platform_target,
  read_rosetta_platform_current_target, ROSETTA_CURRENT_TARGET_PATH,
} from "./rosetta-platform-current-target";

const sha = "a".repeat(64);
const reader = "b".repeat(64);
const target = {
  contract: "rosetta-rule-runtime-target-v1",
  identity_valid: true,
  engine_identity_valid: true,
  read_identity_valid: true,
  read_contract_configured: true,
  ruleset_version: "opaque-producer-a",
  ruleset_sha256: sha,
  installed_ruleset_sha256: sha,
  read_contract_sha256: reader,
  installed_read_contract_sha256: reader,
  selected_at: "2026-12-01T10:35:27.374858+00:00",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Rosetta platform target boundary (engine-neutral)", () => {
  it.each(["opaque-producer-a", "another-engine", "future-generation"])(
    "observes %s without treating it as authorization", producer => {
      expect(observe_rosetta_platform_target({ ...target, ruleset_version: producer })).toEqual({
        authority: "observation_only",
        producer_identity: producer,
        ruleset_sha256: sha,
        installed_ruleset_sha256: sha,
        read_contract_sha256: reader,
        installed_read_contract_sha256: reader,
        selected_at: target.selected_at,
      });
    },
  );

  it.each([
    { contract: "unknown-contract" },
    { identity_valid: false },
    { engine_identity_valid: false },
    { read_identity_valid: false },
    { read_contract_configured: false },
    { identity_valid: undefined },
    { engine_identity_valid: undefined },
    { read_identity_valid: undefined },
    { installed_ruleset_sha256: "f".repeat(64) },
    { installed_ruleset_sha256: undefined },
    { ruleset_sha256: undefined },
    { read_contract_sha256: undefined },
    { read_contract_sha256: "bad" },
    { installed_read_contract_sha256: "f".repeat(64) },
    { installed_read_contract_sha256: undefined },
    { selected_at: undefined },
    { ruleset_version: "" },
  ])("refuses invalid target evidence %j", change => {
    expect(() => observe_rosetta_platform_target({ ...target, ...change }))
      .toThrow("rosetta_platform_target_identity_unattested");
  });

  it("refuses zero and multiple rows instead of selecting the first", () => {
    for (const payload of [[], [target, target]]) {
      expect(decode_rosetta_platform_target(payload)).toEqual({
        ok: false, reason: "unexpected_target_cardinality",
      });
    }
    expect(decode_rosetta_platform_target(null).ok).toBe(false);
    expect(decode_rosetta_platform_target([target])).toEqual({ ok: true, target });
  });

  it("uses the same public platform endpoint across producer changes", async () => {
    vi.stubEnv("ROSETTA_SUPABASE_URL", "https://rosetta.example.test");
    vi.stubEnv("ROSETTA_SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fixture_only");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([target]))
      .mockResolvedValueOnce(Response.json({ ...target, ruleset_version: "future-generation" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await read_rosetta_platform_current_target()).toEqual({ ok: true, target });
    expect(await read_rosetta_platform_current_target()).toMatchObject({
      ok: true, target: { ruleset_version: "future-generation" },
    });
    for (const call of fetchMock.mock.calls) {
      expect(call[0]).toBe("https://rosetta.example.test" + ROSETTA_CURRENT_TARGET_PATH);
      expect(call[1]).toMatchObject({ method: "GET", redirect: "error" });
    }
  });

  it("does not fall back if the platform endpoint is unavailable or invalid", async () => {
    vi.stubEnv("ROSETTA_SUPABASE_URL", "https://rosetta.example.test");
    vi.stubEnv("ROSETTA_SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fixture_only");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("missing", { status: 404 }))
      .mockResolvedValueOnce(Response.json({ ...target, installed_read_contract_sha256: "c".repeat(64) }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await read_rosetta_platform_current_target()).toEqual({ ok: false, reason: "http_404" });
    expect(await read_rosetta_platform_current_target()).toEqual({ ok: false, reason: "rosetta_platform_target_identity_unattested" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the observation worker read-only and quarantined", () => {
    const sync = readFileSync(new URL("./civic-genome-rosetta-generation-target-sync.ts", import.meta.url), "utf8");
    expect(sync).toContain("read_rosetta_platform_current_target()");
    expect(sync).not.toContain("query_with_diagnostics");
    expect(sync).not.toContain("getPool");
    expect(sync).not.toContain("civic_genome_observe_rosetta_generation_target");
    expect(sync).not.toContain("ROSETTA_GENOME_TARGET_SOURCE_BILL_VERSION_ID");
    expect(sync).not.toMatch(/v12|v15|v18/i);
    expect(sync).toContain("observed_not_admitted");
    const quarantine = readFileSync(new URL("./civic-genome-rosetta-publication-quarantine.ts", import.meta.url), "utf8");
    expect(quarantine).toContain("return true;");
  });
});
