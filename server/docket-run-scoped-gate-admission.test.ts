import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Proposal only, applied when the Rosetta lane says the 100-bill draw is
// checked and sealed. Builds on top of the shared text-leaf layer: the gate
// keeps its cache path unchanged and gains a run path that admits exactly the
// sealed, opened run bills, each pinned to the print it drew.
const layer_migration = readFileSync(
  "supabase/migrations/20261212175253_docket_shared_text_leaf_layer.sql",
  "utf8",
);
const proposal = readFileSync(
  "supabase/proposals/20261212_docket_run_scoped_gate_admission.proposal.sql",
  "utf8",
);
const rollback = readFileSync(
  "supabase/proposals/20261212_docket_run_scoped_gate_admission.rollback.sql",
  "utf8",
);
const list_sha = "c8cbfb21d59017b6cde128892757c63d44f586f96cdf6b56aa9393ee14551d72";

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

const gate_rows = "select * from public.docket_current_authoritative_source_v1";
const gate_def = "select pg_get_viewdef('public.docket_current_authoritative_source_v1'::regclass, true) as def";
let db: PGlite;
let layer_viewdef = "";
let layer_columns = "";
const columns_of_gate = async () =>
  (await db.query<{ c: string }>(
    `select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) as c
       from information_schema.columns
      where table_schema = 'public' and table_name = 'docket_current_authoritative_source_v1'`,
  )).rows[0].c;
const gate_bills = async () =>
  (await db.query<{ source_bill_id: number; source_document_key: string }>(
    `select source_bill_id, source_document_key from (${gate_rows}) x order by source_bill_id`,
  )).rows.map(r => `${r.source_bill_id}:${r.source_document_key}`);
const admit = (bill_id: number, key: string) =>
  db.exec(`insert into public.docket_run_scoped_admission (run_id, source_bill_id, source_document_key, list_sha256)
           values ('rosetta-100-2026-12-12', ${bill_id}, '${key}', '${list_sha}')`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(fixture);
  await db.exec(layer_migration);
  layer_viewdef = (await db.query<{ def: string }>(gate_def)).rows[0].def;
  layer_columns = await columns_of_gate();
  await db.exec(`create table gate_before as ${gate_rows}`);
  await db.exec(proposal);
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("Docket run-scoped gate admission (proposal)", () => {
  it("with no admission rows the gate returns exactly what it did before, same columns", async () => {
    expect(await columns_of_gate()).toBe(layer_columns);
    const r = await db.query<{ old_only: number; new_only: number; n: number }>(`
      select (select count(*)::int from (select * from gate_before except all ${gate_rows}) x) as old_only,
             (select count(*)::int from (${gate_rows} except all select * from gate_before) x) as new_only,
             (select count(*)::int from gate_before) as n`);
    expect(r.rows[0]).toEqual({ old_only: 0, new_only: 0, n: 3 });
  });

  it("a run bill the cache path already names is not listed twice", async () => {
    await admit(1, "d1b");
    await db.exec(`update public.docket_run_scoped_admission set sealed_at = now(), opened_at = now() where source_bill_id = 1`);
    expect(await gate_bills()).toEqual(["1:d1b", "2:d2a", "4:d4a"]);
    await db.exec(`update public.docket_run_scoped_admission set closed_at = now() where source_bill_id = 1`);
  });

  it("with the cache stale, only sealed and opened run bills pass, pinned to their print", async () => {
    await db.exec("update public.docket_bill_state_cache set fetched_at = fetched_at - interval '30 days'");
    await db.exec("update public.docket_jurisdiction_activation_run set cache_fetched_at = cache_fetched_at - interval '30 days'");
    expect(await gate_bills()).toEqual([]);
    // Bill 7: never reached the cache path (queue not completed). Pinned to its current leaf.
    await admit(7, "d7a");
    // Bill 8: detail fetched before its queue row, so the cache path never named it.
    await admit(8, "d8a");
    // Bill 2: pinned to a print that is not the current leaf.
    await admit(2, "d2old");
    // Bill 6: no genome version at all.
    await admit(6, "d6a");
    expect(await gate_bills()).toEqual([]); // loaded, not sealed: inert
    await db.exec("update public.docket_run_scoped_admission set sealed_at = now() where closed_at is null");
    expect(await gate_bills()).toEqual([]); // sealed, not opened: inert
    await db.exec("update public.docket_run_scoped_admission set opened_at = now() where closed_at is null");
    expect(await gate_bills()).toEqual(["7:d7a", "8:d8a"]);
  });

  it("run rows satisfy the pipeline's own authority checks", async () => {
    const r = await db.query<{ contract: string; activation_id: string; cache_fetched_at: Date; docket_detail_fetched_at: Date; authority_sha256: string; state: string; session_id: number }>(
      `select contract, activation_id::text, cache_fetched_at, docket_detail_fetched_at, authority_sha256, state, session_id
         from (${gate_rows}) x where source_bill_id = 7`,
    );
    const row = r.rows[0];
    expect(row.contract).toBe("lighthouse-docket-operational-authority-v1");
    expect(row.authority_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(new Date(row.docket_detail_fetched_at).getTime()).toBeGreaterThanOrEqual(new Date(row.cache_fetched_at).getTime());
    expect([row.state, row.session_id]).toEqual(["WA", 2166]);
  });

  it("the drift view reports every pinned print that is no longer current", async () => {
    const r = await db.query<{ source_bill_id: number; pinned_source_document_key: string; current_source_document_key: string | null; drift: string }>(
      `select source_bill_id, pinned_source_document_key, current_source_document_key, drift
         from public.docket_run_scoped_admission_drift order by source_bill_id`,
    );
    expect(r.rows).toEqual([
      { source_bill_id: 2, pinned_source_document_key: "d2old", current_source_document_key: "d2a", drift: "current_leaf_moved" },
      { source_bill_id: 6, pinned_source_document_key: "d6a", current_source_document_key: null, drift: "no_current_leaf" },
    ]);
  });

  it("refuses to open a row that was never sealed, and closing removes it from the gate", async () => {
    await admit(4, "d4a");
    await expect(db.exec(
      "update public.docket_run_scoped_admission set opened_at = now() where source_bill_id = 4 and sealed_at is null",
    )).rejects.toThrow();
    await db.exec("update public.docket_run_scoped_admission set closed_at = now() where source_bill_id = 8");
    expect(await gate_bills()).toEqual(["7:d7a"]);
  });

  it("a run can be stopped before it opens, and two runs cannot both open one bill", async () => {
    await db.exec(`insert into public.docket_run_scoped_admission (run_id, source_bill_id, source_document_key, list_sha256)
                   values ('second-run', 7, 'd7a', '${list_sha}'), ('second-run', 2, 'd2a', '${list_sha}')`);
    await db.exec("update public.docket_run_scoped_admission set sealed_at = now() where run_id = 'second-run'");
    await expect(db.exec(
      "update public.docket_run_scoped_admission set opened_at = now() where run_id = 'second-run' and source_bill_id = 7",
    )).rejects.toThrow();
    // Mixed stages in one run close together: bill 2 sealed, never opened.
    await db.exec("update public.docket_run_scoped_admission set closed_at = now() where run_id = 'second-run' and closed_at is null");
    const open = await db.query<{ n: number }>(
      "select count(*)::int as n from public.docket_run_scoped_admission where run_id = 'second-run' and closed_at is null",
    );
    expect(open.rows[0].n).toBe(0);
    expect(await gate_bills()).toEqual(["7:d7a"]);
  });

  it("rollback restores the shared-layer gate exactly and removes only what the proposal added", async () => {
    await db.exec(rollback);
    expect((await db.query<{ def: string }>(gate_def)).rows[0].def).toBe(layer_viewdef);
    expect(await columns_of_gate()).toBe(layer_columns);
    const r = await db.query<{ t: string | null; v: string | null; l: string | null }>(
      `select to_regclass('public.docket_run_scoped_admission')::text as t,
              to_regclass('public.docket_run_scoped_admission_drift')::text as v,
              to_regclass('public.docket_bill_observed_text_leaf')::text as l`,
    );
    expect(r.rows[0]).toEqual({ t: null, v: null, l: "docket_bill_observed_text_leaf" });
  });
});
