/**
 * Runs a full review of a made-up case in a scratch database built from the
 * real migrations, then looks at what was written and where.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  query: vi.fn(),
  audit: vi.fn(),
  write_access: vi.fn(),
  files: new Map<string, Buffer>(),
}));
vi.mock("./db", () => ({
  getPool: () => ({ query: state.query }),
  verifyCaseOwnership: vi.fn(),
  verifyCaseWriteAccess: state.write_access,
  logAudit: state.audit,
}));
vi.mock("./db-legacy", () => ({ getPool: () => ({ query: state.query }) }));
vi.mock("./intake-source-bytes", () => ({
  read_intake_source_artifact_bytes: async (artifact: { artifact_id: string; artifact_key: string; sha256: string; byte_size: number }) => ({
    artifact_id: artifact.artifact_id,
    artifact_key: artifact.artifact_key,
    storage_key: artifact.artifact_key,
    bytes: state.files.get(artifact.artifact_key)!,
    verified_sha256: artifact.sha256,
    verified_byte_size: artifact.byte_size,
  }),
}));
vi.mock("./intake-governed-legal-registry", async () => {
  const { computeGovernedLegalRegistryHash } = await import("./engines/intake-spine/governed-legal-registry");
  const manifest = {
    contract_version: "luminari.intake.governed-legal-registry.v2" as const,
    source_tables: [],
    claims: [{
      registry_id: 1, claim_type_id: "eviction_unlawful", canonical_name: "Eviction", description: null, jurisdiction_layer: null,
      domain: "housing", governing_standards: [], required_evidence_types: [], allowed_evidence_types: [],
    }],
    elements: [], deadlines: [], workflows: [], workflow_holds: [],
  };
  return { load_governed_legal_registry: async () => ({ manifest, rule_manifest_hash: computeGovernedLegalRegistryHash(manifest) }) };
});

import { DECLARED_INTAKE_CONTEXT_MIME_TYPE } from "@shared/declared-intake-context";
import { build_declared_intake_context } from "./declared-intake-context";
import { read_canonical_case_layer_outputs } from "./intake-case-layer-reader";
import { promoteCaseIntakeSignals } from "./intake-signal-promotion";
import { INTAKE_SPINE_LAYER_NAMES } from "./intake-spine-orchestrator";
import { analyzeRouter } from "./routers/analyze";

const CASE_ID = 501;
const SESSION = "11111111-1111-4111-8111-111111111111";
const CASE_UUID = "22222222-2222-4222-8222-222222222222";
const papers = path.join(__dirname, "engines/intake-spine/__fixtures__/made-up-tenant");
const MIGRATIONS = [
  "20260730134202_universal_intake_spine_foundation",
  "20260804133050_harden_universal_intake_receipt_chain",
  "20260806043309_harden_universal_intake_receipt_v2",
  "20260807204521_generic_intake_layer_execution_receipts_v2",
  "20260807205321_intake_layer_execution_cross_runtime_proof_v3",
  "20260809054837_fence_intake_spine_execution_leases",
  "20260809154150_lock_sealed_intake_layer_runs",
  "20260910180544_intake_message_participant_assertions",
  "20260731185401_signal_architecture_ground_truth",
];

const database = new PGlite({ extensions: { pgcrypto } });
const caller = analyzeRouter.createCaller({ user: { id: 7, role: "user" }, req: {}, res: {} } as never);
const count = async (table: string) =>
  Number((await database.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0].n);

beforeAll(async () => {
  await database.exec(`
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create role anon; create role authenticated; create role service_role;
    create table public.users (id integer primary key);
    create table public.cases (id integer primary key, user_id integer);
    create table public.entry_runs (id uuid primary key);
    create table public.documents (id integer primary key, document_resolution text);
    create table public.signal_events (ingested_at timestamptz);
    create table public.detected_signals_v2 (id integer);
    insert into public.users values (7);
    insert into public.cases values (${CASE_ID}, 7);
  `);
  for (const name of MIGRATIONS) {
    await database.exec(readFileSync(path.join(__dirname, `../supabase/migrations/${name}.sql`), "utf8"));
  }
  state.query.mockImplementation(async (sql: string, values?: unknown[]) => {
    const result = await database.query(sql, values as unknown[]);
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
  });

  await database.query(
    `insert into public.intake_sessions (intake_session_id, owner_user_id, session_type, entry_channel, privacy_mode)
     values ($1, 7, 'live', 'upload', 'private')`, [SESSION]);
  await database.query("insert into public.case_identity_bridge (case_uuid, legacy_case_id) values ($1, $2)", [CASE_UUID, CASE_ID]);
  await database.query(
    `insert into public.case_intake_links (case_uuid, intake_session_id, link_type, is_primary)
     values ($1, $2, 'primary_projection', true)`, [CASE_UUID, SESSION]);

  const statements = readFileSync(path.join(papers, "typed-story.txt"), "utf8").trim().split("\n\n");
  const story = Buffer.from(JSON.stringify(build_declared_intake_context({
    entry_surface: "conversation_intake",
    selection_basis: "deterministic_rules",
    selected_pipeline: "housing",
    statements: statements.map((text, index) => ({ prompt_id: `conversation_statement_${index + 1}`, text })),
  })));
  const files = [
    { name: "story.json", mime: DECLARED_INTAKE_CONTEXT_MIME_TYPE, bytes: story },
    ...readdirSync(papers).filter(name => name.startsWith("sample-")).map(name => ({
      name, mime: name.endsWith(".pdf") ? "application/pdf" : "text/plain", bytes: readFileSync(path.join(papers, name)),
    })),
  ];
  for (const [index, file] of files.entries()) {
    const sha256 = createHash("sha256").update(file.bytes).digest("hex");
    state.files.set(`sha256:${sha256}`, file.bytes);
    await database.query("insert into public.documents values ($1, 'active')", [index + 1]);
    await database.query(
      `insert into public.intake_artifacts
         (intake_session_id, artifact_key, artifact_type, filename, mime_type, byte_size, sha256, artifact_status, availability, evidence_tier, metadata)
       values ($1, $2, 'source_document', $3, $4, $5, $6, 'preserved', 'available', 'user_submitted', $7::jsonb)`,
      [SESSION, `sha256:${sha256}`, file.name, file.mime, file.bytes.length, sha256, JSON.stringify({ legacy_document_id: String(index + 1) })]);
  }
}, 60_000);
afterAll(() => database.close());

describe("a review's results stay in the case", () => {
  it("runs the whole review, saves every layer in the case, and adds nothing to the shared table", async () => {
    const result = await caller.runIntakeSpine({ caseId: CASE_ID, jurisdiction: "WA", asOf: "2026-12-24" });

    expect(new Set(result.receipts.map(receipt => receipt.layer_name))).toEqual(new Set(INTAKE_SPINE_LAYER_NAMES));
    expect(result).not.toHaveProperty("promotion");
    expect(await count("intake_layer_runs")).toBe(result.receipts.length);
    expect(await count("intake_signals")).toBe(0);
    expect(state.query.mock.calls.some(([sql]) => /intake_signal/.test(sql))).toBe(false);

    expect(state.audit).toHaveBeenCalledTimes(1);
    expect(state.audit.mock.calls[0][0]).toMatchObject({ caseId: CASE_ID, action: "run_intake_spine" });
    expect(state.audit.mock.calls[0][0].details).not.toHaveProperty("promoted_signal_count");
  }, 60_000);

  it("still opens the case's own results afterward", async () => {
    for (const layer of INTAKE_SPINE_LAYER_NAMES) {
      const read = await read_canonical_case_layer_outputs(CASE_ID, layer);
      expect(read.state, layer).toBe("canonical_projection");
    }
    const chronology = await read_canonical_case_layer_outputs<unknown[]>(CASE_ID, "chronology_reconstruction");
    expect(chronology.outputs[0].projection_current).toBe(true);
    expect(chronology.outputs[0].data.length).toBeGreaterThan(0);
  });

  it("answers an older page plainly and writes nothing", async () => {
    state.query.mockClear();
    state.write_access.mockClear();
    const answer = await caller.promoteIntakeSignals({ caseId: CASE_ID, jurisdiction: "WA" });
    expect(answer).toEqual({ caseId: CASE_ID, copied: false, message: "The results of a review stay in this case. Nothing is copied anywhere else." });
    expect(state.write_access).toHaveBeenCalledWith(CASE_ID, 7);
    expect(state.query).not.toHaveBeenCalled();
    expect(await count("intake_signals")).toBe(0);
  });

  it("would have seen a copy: the retired writer still fills the table when called by hand", async () => {
    await promoteCaseIntakeSignals(CASE_ID, "WA");
    expect(await count("intake_signals")).toBeGreaterThan(0);
  });

  it("has nothing on the site that calls the retired writer", () => {
    const callers = (readdirSync(__dirname, { recursive: true }) as string[])
      .filter(name => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "intake-signal-promotion.ts")
      .filter(name => /intake-signal-promotion|register_intake_signal_v1/.test(readFileSync(path.join(__dirname, name), "utf8")));
    expect(callers).toEqual([]);
  });
});
