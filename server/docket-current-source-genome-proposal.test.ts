import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Proposal only: nothing here is applied to Lighthouse. The live apply waits
// for Alexander's yes. These checks prove the successor view returns current
// rows with no dependence on docket_bill_state_cache or the wall clock, and
// that it leaves the Rosetta enqueue gate (docket_current_authoritative_source_v1)
// untouched.
const proposal = readFileSync(
  "supabase/proposals/20261212_docket_current_source_genome_v1.proposal.sql",
  "utf8",
);
const rollback = readFileSync(
  "supabase/proposals/20261212_docket_current_source_genome_v1.rollback.sql",
  "utf8",
);
const sql_only = (text: string) =>
  text
    .split("\n")
    .filter(line => !line.trim().startsWith("--"))
    .join("\n")
    .replace(/comment on view[\s\S]*?';/i, "");

let db: PGlite;

// Column types copied from live information_schema (2026-12-12), only the
// columns the view reads. Rows are structural identifiers, no bill text.
const schema = `
create table public.docket_bill_state_cache (
  id bigserial primary key, state text unique, session_id integer, bills jsonb,
  fetched_at timestamptz, updated_at timestamptz);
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
  JSON.stringify({ session_id: id, year_end, year_start: year_end - 1, prior, sine_die });
const bill = (state: string, session_json: string) => {
  const s = JSON.parse(session_json);
  return JSON.stringify({ state, session_id: s.session_id, session: s });
};

const fixture = `
-- The frozen cache: one stale row. The view must not care.
insert into public.docket_bill_state_cache (state, session_id, bills, fetched_at, updated_at)
values ('WA', 2166, '[{"bill_id": 1}]', '2026-11-20T09:05:30Z', '2026-11-20T09:05:30Z');

insert into public.docket_bill_detail_cache (bill_id, bill, fetched_at) values
  -- WA current session (sine_die=1, prior=0 -> chosen by the "not prior" fallback, newest year)
  (1, '${bill("WA", session(2166, 2026, 0, 1))}', '2026-11-24T01:10:18Z'),
  (2, '${bill("WA", session(2166, 2026, 0, 1))}', '2026-08-06T18:44:53Z'),
  -- WA older session, marked prior: excluded
  (3, '${bill("WA", session(2100, 2024, 1, 1))}', '2026-11-24T01:10:18Z'),
  -- CO: a session the provider marks current beats a newer-looking one marked prior
  (4, '${bill("CO", session(2243, 2026, 0, 0))}', '2026-11-20T00:00:00Z'),
  (5, '${bill("CO", session(2300, 2027, 1, 0))}', '2026-11-20T00:00:00Z'),
  -- WA current-session bill whose text has no genome version: excluded
  (6, '${bill("WA", session(2166, 2026, 0, 1))}', '2026-11-24T01:10:18Z');

insert into public.docket_bill_source_document
  (source_document_key, source_bill_id, provider_document_id, document_family, provider_sequence,
   stage_rank, source_url, provider_hash, provider_date, latest_observed_at) values
  ('d1a', 1, 101, 'text', 1, 1, 'https://example.invalid/1a', 'h1a', '2025-01-10', '2026-11-24T01:10:18Z'),
  ('d1b', 1, 102, 'text', 2, 2, 'https://example.invalid/1b', 'h1b', '2025-03-01', '2026-11-24T01:10:18Z'),
  ('d1x', 1, 103, 'amendment', 3, 3, 'https://example.invalid/1x', 'h1x', '2025-03-02', '2026-11-24T01:10:18Z'),
  ('d2a', 2, 201, 'text', 1, 1, 'https://example.invalid/2a', 'h2a', '2025-02-01', '2026-08-06T18:44:53Z'),
  -- document last observed at an earlier fetch than the detail record: excluded
  ('d2old', 2, 202, 'text', 0, 0, 'https://example.invalid/2old', 'h2o', '2025-01-01', '2026-07-01T00:00:00Z'),
  ('d3a', 3, 301, 'text', 1, 1, 'https://example.invalid/3a', 'h3a', '2023-02-01', '2026-11-24T01:10:18Z'),
  ('d4a', 4, 401, 'text', 1, 1, 'https://example.invalid/4a', 'h4a', '2026-02-01', '2026-11-20T00:00:00Z'),
  ('d5a', 5, 501, 'text', 1, 1, 'https://example.invalid/5a', 'h5a', '2026-02-01', '2026-11-20T00:00:00Z'),
  ('d6a', 6, 601, 'text', 1, 1, 'https://example.invalid/6a', 'h6a', '2026-02-01', '2026-11-24T01:10:18Z');

insert into public.civic_genome_bill_version
  (bill_version_id, genome_bill_id, source_document_key, source_bill_id, document_family, predecessor_bill_version_id) values
  ('00000000-0000-0000-0000-0000000001a0', '00000000-0000-0000-0000-000000000001', 'd1a', 1, 'text', null),
  ('00000000-0000-0000-0000-0000000001b0', '00000000-0000-0000-0000-000000000001', 'd1b', 1, 'text', '00000000-0000-0000-0000-0000000001a0'),
  ('00000000-0000-0000-0000-0000000001c0', '00000000-0000-0000-0000-000000000001', 'd1x', 1, 'amendment', '00000000-0000-0000-0000-0000000001b0'),
  ('00000000-0000-0000-0000-0000000002a0', '00000000-0000-0000-0000-000000000002', 'd2a', 2, 'text', null),
  ('00000000-0000-0000-0000-0000000002b0', '00000000-0000-0000-0000-000000000002', 'd2old', 2, 'text', null),
  ('00000000-0000-0000-0000-0000000003a0', '00000000-0000-0000-0000-000000000003', 'd3a', 3, 'text', null),
  ('00000000-0000-0000-0000-0000000004a0', '00000000-0000-0000-0000-000000000004', 'd4a', 4, 'text', null),
  ('00000000-0000-0000-0000-0000000005a0', '00000000-0000-0000-0000-000000000005', 'd5a', 5, 'text', null);
`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(fixture);
  await db.exec(proposal);
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("Docket current source from the genome (proposal)", () => {
  it("does not read the frozen cache or the wall clock", () => {
    const body = sql_only(proposal).toLowerCase();
    expect(body).not.toContain("docket_bill_state_cache");
    expect(body).not.toMatch(/\bnow\s*\(/);
    expect(body).not.toContain("current_timestamp");
    expect(body).not.toContain("current_date");
    expect(body).not.toMatch(/interval/);
  });

  it("leaves the Rosetta enqueue gate and its trigger untouched", () => {
    const body = sql_only(proposal).toLowerCase();
    expect(body).not.toContain("docket_current_authoritative_source_v1");
    expect(body).not.toContain("enqueue_docket_current_authoritative_version_v1");
    expect(body).not.toMatch(/create\s+(or\s+replace\s+)?(function|trigger)/);
    expect(body).not.toMatch(/\b(insert|update|delete|truncate)\b/);
  });

  it("stored definition has no reference to the cache", async () => {
    const r = await db.query<{ def: string }>(
      "select pg_get_viewdef('public.docket_current_source_genome_v1'::regclass, true) as def",
    );
    expect(r.rows[0].def).not.toContain("docket_bill_state_cache");
  });

  it("returns the current text of each current-session bill, one row per bill, with its as-of date", async () => {
    const r = await db.query<{
      state: string; session_id: number; source_bill_id: number;
      source_document_key: string; as_of: Date; source_sha256: string;
    }>(
      `select state, session_id, source_bill_id, source_document_key, as_of, source_sha256
         from public.docket_current_source_genome_v1 order by source_bill_id`,
    );
    expect(r.rows.map(x => [x.state, x.session_id, x.source_bill_id, x.source_document_key])).toEqual([
      ["WA", 2166, 1, "d1b"], // newest text leaf; the amendment successor does not displace text
      ["WA", 2166, 2, "d2a"], // document from an older observation excluded
      ["CO", 2243, 4, "d4a"], // provider-current session wins over a prior-marked one
    ]);
    expect(new Date(r.rows[0].as_of).toISOString()).toBe("2026-11-24T01:10:18.000Z");
    for (const row of r.rows) expect(row.source_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("still returns rows when the cache is empty", async () => {
    await db.exec("delete from public.docket_bill_state_cache");
    const r = await db.query<{ n: number }>(
      "select count(*)::int as n from public.docket_current_source_genome_v1",
    );
    expect(r.rows[0].n).toBe(3);
  });

  it("is deterministic: the same inputs give the same hashes", async () => {
    const a = await db.query<{ h: string }>(
      "select string_agg(source_sha256, ',' order by source_bill_id) as h from public.docket_current_source_genome_v1",
    );
    const b = await db.query<{ h: string }>(
      "select string_agg(source_sha256, ',' order by source_bill_id) as h from public.docket_current_source_genome_v1",
    );
    expect(a.rows[0].h).toBe(b.rows[0].h);
  });

  it("rollback removes exactly what the proposal created", async () => {
    await db.exec(rollback);
    const r = await db.query<{ v: string | null; i: string | null }>(
      `select to_regclass('public.docket_current_source_genome_v1')::text as v,
              to_regclass('public.idx_civic_genome_bill_version_source_text')::text as i`,
    );
    expect(r.rows[0]).toEqual({ v: null, i: null });
    const t = await db.query<{ n: number }>("select count(*)::int as n from public.civic_genome_bill_version");
    expect(t.rows[0].n).toBe(8);
  });
});
