/** Runs the migration in a scratch Postgres, on a view shaped like the live one. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/20261224170000_unified_resources_real_civic_rows_only.sql"), "utf8");
const database = new PGlite();

const names = async () => (await database.query<{ name: string }>("select name from unified_resources order by name")).rows.map(row => row.name);

beforeAll(async () => {
  await database.exec(`
    create table registry_programs (id text, name text);
    create table normalized_civic_resource (id text, name text, source_key text, normalized_payload jsonb);
    create table raw_table_cells (id integer primary key, cell_text text);
    insert into raw_table_cells values
      (17275, 'Purpose / Who It Helps'),
      (13, E'Min. Wage\\n$7.25/hr (federal floor)'),
      (5899, E'2-1-1 Florida — Crisis Helpline & Resource Navigation\\nStatewide network, ,  \\n📞 2-1-1  ·  myflorida211.org\\nEligibility: All Florida residents'),
      (6764, E'Greater Chicago Food Depository\\n📞 773-247-3663 · chicagosfoodbank.org\\nEligibility: Anyone in Cook County needing food assistance');
    insert into registry_programs values ('lmn_1', 'Basic Food (WA SNAP)');
    insert into normalized_civic_resource values
      ('a', 'Kelso Community Services Office', 'wa_dshs', '{"source": "wa_dshs_office_locator"}'),
      ('b', 'An office with no payload', null, null),
      ('c', 'Purpose / Who It Helps', 'registry_entity_extraction_v4', '{"program_id": "RTCELL_17275"}'),
      ('d', 'Basic Food (WA SNAP)', 'registry_entity_extraction_v4', '{"program_id": "RP_lmn_1"}'),
      ('e', 'Min. Wage', 'RTCELL_13', '{"program_id": "RTCELL_13", "backfill": "raw_parse_v1"}'),
      ('f', E'Greater Chicago Food Depository\\n📞 773-247-3663 · chicagosfood', 'registry_entity_extraction_v4', '{"program_id": "RTCELL_6764"}'),
      ('h', '2-1-1 Florida — Crisis Helpline & Resource Navigation', 'RTCELL_5899', '{"program_id": "RTCELL_5899", "backfill": "raw_parse_v1"}'),
      ('g', 'Greater Chicago Food Depository', 'RTCELL_6764', '{"program_id": "RTCELL_6764", "backfill": "raw_parse_v1"}');
    create view unified_resources with (security_invoker = true) as
      select row_number() over (order by sub.source_table, sub.source_id)::int as id, sub.name from (
        select 'registry_programs'::text as source_table, rp.id as source_id, rp.name from registry_programs rp
        union all
        select 'normalized_civic_resource'::text, ncr.id, ncr.name from normalized_civic_resource ncr
      ) sub;`);
}, 60_000);
afterAll(() => database.close());

const kept_names = ["2-1-1 Florida — Crisis Helpline & Resource Navigation", "An office with no payload", "Basic Food (WA SNAP)", "Greater Chicago Food Depository", "Kelso Community Services Office"];

it("keeps real offices, whole-office cells included, and deletes nothing", async () => {
  expect(await names()).toHaveLength(9);
  await database.exec(migration);
  expect(await names()).toEqual(kept_names);
  const { rows } = await database.query("select count(*)::int as stored from normalized_civic_resource");
  expect(rows).toEqual([{ stored: 8 }]);
  const options = await database.query("select reloptions from pg_class where relname = 'unified_resources'");
  expect(options.rows).toEqual([{ reloptions: ["security_invoker=true"] }]);
});

it("changes nothing on a second run", async () => {
  const definition = async () => (await database.query("select pg_get_viewdef('unified_resources'::regclass) as text")).rows;
  const before = await definition();
  await database.exec(migration);
  expect(await definition()).toEqual(before);
  expect(await names()).toEqual(kept_names);
});

it("refuses a view that is filtered some other way", async () => {
  await database.exec(`create or replace view unified_resources with (security_invoker = true) as
    select 1 as id, ncr.name from normalized_civic_resource ncr where ncr.name is not null`);
  await expect(database.exec(migration)).rejects.toThrow("in another way");
});
