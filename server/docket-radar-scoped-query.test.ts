import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const source = readFileSync("server/routes/docket.ts", "utf8");
// Execute the actual current route SQL against convincing legacy coverage fixtures.
const query = source.match(/`(with requested\(source_bill_id\)[\s\S]*?)`,\s*\[batch\]/)![1];
let db: PGlite;
beforeAll(async () => {
 db = new PGlite();
 await db.exec(`
 create table civic_genome_bill_version (
  genome_bill_id text, bill_version_id text primary key, source_bill_id integer,
  document_family text, base_bill_version_id text, stage_rank integer, provider_sequence integer,
  created_at integer, assembly_run_id text, prism_verification_run_id text, processing_state text
 );
 create table civic_genome_prism_verification_binding (assembly_run_id text, trait_id text);
 create table civic_genome_trait (trait_id text primary key, trait_class text);
 create table civic_genome_lifecycle_event_v2 (genome_bill_id text, state_code text, source_bill_id integer, source_event_key text, event_type text, observed_at timestamptz, importance integer);
 create table civic_genome_lifecycle_source_revision_v3 (genome_bill_id text, source_event_keys text[], observed_at timestamptz, created_at timestamptz, source_revision_id text);
 create table docket_bill_next_floor_event (bill_id integer, next_event_date text, next_event_class text, next_event_description text);
 insert into civic_genome_bill_version values
 ('a','a0',1,'text',null,0,0,0,'a0','p','verified'),
 ('a','a1',1,'text','a0',1,1,1,'a1','p','verified_with_findings'),
 ('a','a2',1,'text','a1',2,2,2,'a2','p','verified'),
 ('a','anull',1,'text',null,null,null,3,'anull',null,'pending'),
 ('b','b0',2,'text',null,0,0,0,'b0',null,'pending'),
 ('b','b1',2,'text','b0',1,1,1,'b1','p','verified'),
 ('c','c0',3,'text',null,0,0,0,'c0','p','verified'),
 ('d','d0',4,'text',null,0,0,0,null,null,'pending'),
 ('outside','o0',99,'text',null,0,0,0,'o0','p','verified');
 insert into civic_genome_trait values ('h0','HELP'),('h2','HELP'),('old','OVERRIDES'),('new','WORKFLOW'),('other','DEFINITIONS');
 insert into civic_genome_prism_verification_binding values
 ('a0','h0'),('a0','h0'),('a0','old'),('a1','other'),('a2','h2'),('a2','new'),
 ('anull','other'),('b0','h0'),('b1','new'),('c0','h0'),('o0','other');
 insert into civic_genome_lifecycle_event_v2 values ('a','WA',1,'a1','introduced',now(),0),('a','WA',1,'a2','amended',now(),0),('outside','CO',99,'o1','amended',now(),99);
 insert into civic_genome_lifecycle_source_revision_v3 values ('a',array['a1','a2'],now(),now(),'r1'),('outside',array['o1'],now(),now(),'r2');
 insert into docket_bill_next_floor_event values (1,'2026-09-15','floor_action','fixture'),(99,'2026-09-16','floor_action','outside');
 `);
 await db.exec(readFileSync("supabase/migrations/20260914082817_docket_drift_completed_verification_coverage.sql", "utf8"));
}, 30_000);
afterAll(async () => { await db?.close(); });

describe("source-only Docket radar during structural quarantine", () => {
 it("retains source velocity/calendar while refusing apparent legacy drift coverage", async () => {
  const ids = [1,2,3,4,777];
  const actual = (await db.query<Record<string, unknown>>(query, [ids])).rows;
  expect(actual.map(r => r.source_bill_id).sort()).toEqual(ids.sort());
  expect(actual.find(r => r.source_bill_id === 1)).toMatchObject({
   events_14d: 2, amended_7d: 1,
   next_event_date: "2026-09-15", next_event_class: "floor_action",
  });
  expect(Number(actual.find(r => r.source_bill_id === 1)?.velocity_score)).toBeCloseTo(4, 3);
  for (const row of actual) expect(row).toMatchObject({
   trait_class: null, base_count: null, latest_count: null, delta: null,
   base_has_trait_coverage: false, latest_has_trait_coverage: false,
  });
  expect(actual.some(r => r.source_bill_id === 99)).toBe(false);
 });
 it("preserves an empty request", async () => {
  expect((await db.query(query, [[]])).rows).toEqual([]);
 });
 it("does not read interpretations and retains the five-second budget", () => {
  expect(query).not.toMatch(/civic_genome_(?:bill_version|trait|prism)|rosetta|trait_id|count\(distinct/i);
  expect(query).toMatch(/public.civic_genome_lifecycle_event_v2\s+where source_bill_id = any\(\$1/);
  expect(query).toMatch(/public.civic_genome_lifecycle_source_revision_v3\s+where genome_bill_id=g.genome_bill_id/);
  expect(query).toMatch(/public.docket_bill_next_floor_event\s+where bill_id = any\(\$1/);
  expect(source).toContain('structural_state: "quarantined"');
  expect(source).toContain("structural_reason: GENOME_ROSETTA_PUBLICATION_QUARANTINE_REASON");
  expect(source).not.toContain("existing.drift.push");
  expect(source).toMatch(/label: "docket_radar_state_projection",\s*pool_acquire_timeout_ms: 1_000,\s*query_timeout_ms: query_budget_ms/);
 });
});
