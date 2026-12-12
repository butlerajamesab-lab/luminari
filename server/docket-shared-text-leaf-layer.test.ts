import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Proposal only: nothing here is applied to Lighthouse. The live apply waits
// for Alexander's yes.
//
// Build on top, never beside: the gate docket_current_authoritative_source_v1
// is redefined on a shared layer that holds its own former eligible +
// lineage_leaf logic, and the cache-free reader sits on the same layer. These
// checks prove the gate returns the same rows as before (row for row), the
// reader needs no cache and no clock, and the rollback restores the gate exactly.
const original_file = readFileSync(
  "supabase/verification/docket_current_authoritative_source_v1_original_20261212.sql",
  "utf8",
);
const proposal = readFileSync(
  "supabase/migrations/20261212175253_docket_shared_text_leaf_layer.sql",
  "utf8",
);
const rollback = readFileSync(
  "supabase/verification/20261212175253_docket_shared_text_leaf_layer_ROLLBACK.sql",
  "utf8",
);
const migration_20261002 = readFileSync(
  "supabase/migrations/20261002061000_docket_quota_safe_current_window.sql",
  "utf8",
);
const comparison_script = readFileSync(
  "supabase/verification/docket_authority_gate_row_comparison_20261212.sql",
  "utf8",
);
const strip_comment_lines = (text: string) =>
  text.split("\n").filter(line => !line.trim().startsWith("--")).join("\n").trim();

// md5(pg_get_viewdef(gate, true)) read from live Lighthouse on 2026-12-12.
const live_gate_viewdef_md5 = "4a73661c0a422022837baa26968fd348";

const schema = `
create schema extensions;
create function extensions.digest(data bytea, type text) returns bytea
  language sql immutable as $$ select sha256(data) $$;
create table public.docket_bill_state_cache (
  id uuid default gen_random_uuid() primary key, state text unique, session_id integer,
  session_title text, bills jsonb, bill_count integer, fetched_at timestamptz, source text,
  created_at timestamptz, updated_at timestamptz, sessions jsonb);
create table public.docket_jurisdiction_activation_run (
  activation_id uuid primary key, state text, session_id integer, cache_fetched_at timestamptz);
create table public.docket_jurisdiction_activation_bill (
  activation_id uuid, queue_id uuid, state text, session_id integer, source_bill_id integer);
create table public.docket_bill_processing_queue (
  queue_id uuid primary key, source_bill_id integer, queue_state text, created_at timestamptz);
create table public.docket_bill_detail_cache (
  bill_id integer primary key, bill jsonb, fetched_at timestamptz);
create table public.docket_bill_source_document (
  source_document_key text primary key, source_bill_id integer, provider_document_id bigint,
  document_family text, provider_document_type text, normalized_version_type text,
  provider_sequence integer, stage_rank integer, source_url text, provider_url text,
  provider_hash text, provider_size bigint, provider_date date, latest_observed_at timestamptz);
create table public.civic_genome_bill_version (
  bill_version_id uuid primary key, genome_bill_id uuid, source_document_key text,
  source_bill_id integer, document_family text, predecessor_bill_version_id uuid);
`;

const session = (id: number, year_end: number, prior: number, sine_die: number) =>
  ({ session_id: id, year_end, year_start: year_end - 1, prior, sine_die });
const bill = (state: string, s: ReturnType<typeof session>) =>
  JSON.stringify({ state, session_id: s.session_id, session: s });
const wa = session(2166, 2026, 0, 1);
const wa_old = session(2100, 2024, 1, 1);
const co = session(2243, 2026, 0, 0);
const co_prior = session(2300, 2027, 1, 0);
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

// Structural identifiers only, no bill text. The cache is fresh here so the
// gate is non-empty and the row-for-row comparison means something.
const fixture = `
insert into public.docket_bill_state_cache (state, session_id, bills, fetched_at) values
  ('WA', 2166, '[{"bill_id":1},{"bill_id":2},{"bill_id":6},{"bill_id":7},{"bill_id":8}]', now() - interval '1 hour'),
  ('CO', 2243, '[{"bill_id":4}]', now() - interval '2 hours');
insert into public.docket_jurisdiction_activation_run (activation_id, state, session_id, cache_fetched_at)
  select '${uuid(901)}', 'WA', 2166, fetched_at from public.docket_bill_state_cache where state = 'WA';
insert into public.docket_jurisdiction_activation_run (activation_id, state, session_id, cache_fetched_at)
  select '${uuid(902)}', 'CO', 2243, fetched_at from public.docket_bill_state_cache where state = 'CO';
insert into public.docket_bill_processing_queue (queue_id, source_bill_id, queue_state, created_at) values
  ('${uuid(801)}', 1, 'completed', '2026-11-01T00:00:00Z'),
  ('${uuid(802)}', 2, 'completed', '2026-08-01T00:00:00Z'),
  ('${uuid(804)}', 4, 'completed', '2026-11-01T00:00:00Z'),
  ('${uuid(806)}', 6, 'completed', '2026-11-01T00:00:00Z'),
  ('${uuid(807)}', 7, 'eligible',  '2026-11-01T00:00:00Z'),
  ('${uuid(808)}', 8, 'completed', '2026-12-01T00:00:00Z');
insert into public.docket_jurisdiction_activation_bill (activation_id, queue_id, state, session_id, source_bill_id) values
  ('${uuid(901)}', '${uuid(801)}', 'WA', 2166, 1),
  ('${uuid(901)}', '${uuid(802)}', 'WA', 2166, 2),
  ('${uuid(901)}', '${uuid(806)}', 'WA', 2166, 6),
  ('${uuid(901)}', '${uuid(807)}', 'WA', 2166, 7),
  ('${uuid(901)}', '${uuid(808)}', 'WA', 2166, 8),
  ('${uuid(902)}', '${uuid(804)}', 'CO', 2243, 4);
insert into public.docket_bill_detail_cache (bill_id, bill, fetched_at) values
  (1, '${bill("WA", wa)}', '2026-11-24T01:10:18Z'),
  (2, '${bill("WA", wa)}', '2026-08-06T18:44:53Z'),
  (3, '${bill("WA", wa_old)}', '2026-11-24T01:10:18Z'),
  (4, '${bill("CO", co)}', '2026-11-20T00:00:00Z'),
  (5, '${bill("CO", co_prior)}', '2026-11-20T00:00:00Z'),
  (6, '${bill("WA", wa)}', '2026-11-24T01:10:18Z'),
  (7, '${bill("WA", wa)}', '2026-11-24T01:10:18Z'),
  (8, '${bill("WA", wa)}', '2026-11-24T01:10:18Z');
insert into public.docket_bill_source_document
  (source_document_key, source_bill_id, provider_document_id, document_family, provider_sequence,
   stage_rank, source_url, provider_hash, provider_date, latest_observed_at) values
  ('d1a', 1, 101, 'text', 1, 1, 'https://example.invalid/1a', 'h1a', '2025-01-10', '2026-11-24T01:10:18Z'),
  ('d1b', 1, 102, 'text', 2, 2, 'https://example.invalid/1b', 'h1b', '2025-03-01', '2026-11-24T01:10:18Z'),
  ('d1x', 1, 103, 'amendment', 3, 3, 'https://example.invalid/1x', 'h1x', '2025-03-02', '2026-11-24T01:10:18Z'),
  ('d2a', 2, 201, 'text', 1, 1, 'https://example.invalid/2a', 'h2a', '2025-02-01', '2026-08-06T18:44:53Z'),
  ('d2old', 2, 202, 'text', 0, 0, 'https://example.invalid/2old', 'h2o', '2025-01-01', '2026-07-01T00:00:00Z'),
  ('d3a', 3, 301, 'text', 1, 1, 'https://example.invalid/3a', 'h3a', '2023-02-01', '2026-11-24T01:10:18Z'),
  ('d4a', 4, 401, 'text', 1, 1, 'https://example.invalid/4a', 'h4a', '2026-02-01', '2026-11-20T00:00:00Z'),
  ('d5a', 5, 501, 'text', 1, 1, 'https://example.invalid/5a', 'h5a', '2026-02-01', '2026-11-20T00:00:00Z'),
  ('d6a', 6, 601, 'text', 1, 1, 'https://example.invalid/6a', 'h6a', '2026-02-01', '2026-11-24T01:10:18Z'),
  ('d7a', 7, 701, 'text', 1, 1, 'https://example.invalid/7a', 'h7a', '2026-02-01', '2026-11-24T01:10:18Z'),
  ('d8a', 8, 801, 'text', 1, 1, 'https://example.invalid/8a', 'h8a', '2026-02-01', '2026-11-24T01:10:18Z');
insert into public.civic_genome_bill_version
  (bill_version_id, genome_bill_id, source_document_key, source_bill_id, document_family, predecessor_bill_version_id) values
  ('${uuid(11)}', '${uuid(1)}', 'd1a', 1, 'text', null),
  ('${uuid(12)}', '${uuid(1)}', 'd1b', 1, 'text', '${uuid(11)}'),
  ('${uuid(13)}', '${uuid(1)}', 'd1x', 1, 'amendment', '${uuid(12)}'),
  ('${uuid(21)}', '${uuid(2)}', 'd2a', 2, 'text', null),
  ('${uuid(22)}', '${uuid(2)}', 'd2old', 2, 'text', null),
  ('${uuid(31)}', '${uuid(3)}', 'd3a', 3, 'text', null),
  ('${uuid(41)}', '${uuid(4)}', 'd4a', 4, 'text', null),
  ('${uuid(51)}', '${uuid(5)}', 'd5a', 5, 'text', null),
  ('${uuid(71)}', '${uuid(7)}', 'd7a', 7, 'text', null),
  ('${uuid(81)}', '${uuid(8)}', 'd8a', 8, 'text', null);
`;
// Bill 6: no genome version. Bill 7: queue not completed. Bill 8: detail
// fetched before its queue row was created. Bill 3: older session, not in cache.

const gate_rows = "select * from public.docket_current_authoritative_source_v1";
const gate_def = "select pg_get_viewdef('public.docket_current_authoritative_source_v1'::regclass, true) as def";
let db: PGlite;
let original_viewdef = "";
let original_columns = "";

const columns_of_gate = async () =>
  (await db.query<{ c: string }>(
    `select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) as c
       from information_schema.columns
      where table_schema = 'public' and table_name = 'docket_current_authoritative_source_v1'`,
  )).rows[0].c;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(fixture);
  await db.exec(original_file);
  original_viewdef = (await db.query<{ def: string }>(gate_def)).rows[0].def;
  original_columns = await columns_of_gate();
  await db.exec(`create table gate_before as ${gate_rows}`);
  await db.exec(proposal);
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("Docket shared text-leaf layer (proposal)", () => {
  it("the original definition file is the live gate and the last migration that set it", async () => {
    expect(strip_comment_lines(original_file)).toBe(
      strip_comment_lines(migration_20261002.split("\n").slice(70, 213).join("\n")),
    );
    const md5 = (await db.query<{ m: string }>("select md5($1) as m", [original_viewdef])).rows[0].m;
    expect(md5).toBe(live_gate_viewdef_md5);
  });

  it("gate keeps the same columns in the same order", async () => {
    expect(await columns_of_gate()).toBe(original_columns);
  });

  it("gate returns the same rows as before, row for row, including the authority hash", async () => {
    const r = await db.query<{ old_only: number; new_only: number; before: number; after: number }>(`
      select (select count(*)::int from (select * from gate_before except all ${gate_rows}) x) as old_only,
             (select count(*)::int from (${gate_rows} except all select * from gate_before) x) as new_only,
             (select count(*)::int from gate_before) as before,
             (select count(*)::int from (${gate_rows}) x) as after`);
    expect(r.rows[0]).toEqual({ old_only: 0, new_only: 0, before: 3, after: 3 });
    const keys = (await db.query<{ k: string }>(
      `select string_agg(source_document_key, ',' order by source_bill_id) as k from (${gate_rows}) x`,
    )).rows[0].k;
    expect(keys).toBe("d1b,d2a,d4a");
  });

  it("the live comparison script runs and agrees on this fixture", async () => {
    const select_only = strip_comment_lines(comparison_script)
      .split("\n").filter(line => !line.startsWith("set ")).join("\n");
    const r = await db.query<{ old_only: number; new_only: number; old_rows: number; new_rows: number }>(
      `select old_only::int, new_only::int, old_rows::int, new_rows::int from (${select_only.replace(/;\s*$/, "")}) x`,
    );
    expect(r.rows[0]).toEqual({ old_only: 0, new_only: 0, old_rows: 3, new_rows: 3 });
  });

  it("gate is built on the shared layer, and its lineage logic exists only there", async () => {
    const def = (await db.query<{ def: string }>(gate_def)).rows[0].def;
    expect(def).toContain("docket_bill_observed_text_leaf");
    expect(def).not.toContain("predecessor_bill_version_id");
    expect(def).not.toContain("docket_bill_source_document");
  });

  it("gate stays closed when the cache is stale; the reader does not", async () => {
    await db.exec("update public.docket_bill_state_cache set fetched_at = fetched_at - interval '30 days'");
    await db.exec("update public.docket_jurisdiction_activation_run set cache_fetched_at = cache_fetched_at - interval '30 days'");
    const gate = await db.query<{ n: number }>(`select count(*)::int as n from (${gate_rows}) x`);
    expect(gate.rows[0].n).toBe(0);
    const reader = await db.query<{ n: number }>(
      "select count(*)::int as n from public.docket_current_source_genome_v1",
    );
    expect(reader.rows[0].n).toBe(5); // bills 1, 2, 4, 7, 8; bill 6 has no genome version
  });

  it("reader returns the current text of each current-session bill, without the cache or the clock", async () => {
    const def = (await db.query<{ def: string }>(
      "select pg_get_viewdef('public.docket_current_source_genome_v1'::regclass, true) as def",
    )).rows[0].def.toLowerCase();
    const layer = (await db.query<{ def: string }>(
      "select pg_get_viewdef('public.docket_bill_observed_text_leaf'::regclass, true) as def",
    )).rows[0].def.toLowerCase();
    for (const text of [def, layer]) {
      expect(text).not.toContain("docket_bill_state_cache");
      expect(text).not.toMatch(/now\(\)|current_timestamp|current_date|interval/);
    }
    await db.exec("delete from public.docket_bill_state_cache");
    const r = await db.query<{ state: string; session_id: number; source_bill_id: number; source_document_key: string }>(
      `select state, session_id, source_bill_id, source_document_key
         from public.docket_current_source_genome_v1 order by source_bill_id`,
    );
    // The reader has no queue or activation conditions, so bills 7 and 8 (held
    // out of the gate) appear; bill 3 (prior session) and bill 5 (prior-marked
    // session) do not; bill 6 has no genome version.
    expect(r.rows.map(x => [x.state, x.session_id, x.source_bill_id, x.source_document_key])).toEqual([
      ["WA", 2166, 1, "d1b"],
      ["WA", 2166, 2, "d2a"],
      ["CO", 2243, 4, "d4a"],
      ["WA", 2166, 7, "d7a"],
      ["WA", 2166, 8, "d8a"],
    ]);
  });

  it("rollback restores the gate exactly and removes only what the proposal added", async () => {
    const restore = rollback.split("-- BEGIN RESTORE\n")[1].split("-- END RESTORE")[0];
    expect(restore.trim()).toBe(original_file.split("\n").slice(3).join("\n").trim());
    await db.exec(rollback);
    const def = (await db.query<{ def: string }>(gate_def)).rows[0].def;
    expect(def).toBe(original_viewdef);
    expect(await columns_of_gate()).toBe(original_columns);
    const r = await db.query<{ v: string | null; l: string | null; i: string | null }>(
      `select to_regclass('public.docket_current_source_genome_v1')::text as v,
              to_regclass('public.docket_bill_observed_text_leaf')::text as l,
              to_regclass('public.idx_civic_genome_bill_version_source_text')::text as i`,
    );
    expect(r.rows[0]).toEqual({ v: null, l: null, i: null });
  });
});
