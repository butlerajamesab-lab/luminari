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
    create table normalized_civic_resource (id text, name text, normalized_payload jsonb);
    insert into registry_programs values ('lmn_1', 'Basic Food (WA SNAP)');
    insert into normalized_civic_resource values
      ('a', 'Kelso Community Services Office', '{"source": "wa_dshs_office_locator"}'),
      ('b', 'An office with no payload', null),
      ('c', 'Purpose / Who It Helps', '{"program_id": "RTCELL_17275"}'),
      ('d', 'Basic Food (WA SNAP)', '{"program_id": "RP_lmn_1"}');
    create view unified_resources with (security_invoker = true) as
      select row_number() over (order by sub.source_table, sub.source_id)::int as id, sub.name from (
        select 'registry_programs'::text as source_table, rp.id as source_id, rp.name from registry_programs rp
        union all
        select 'normalized_civic_resource'::text, ncr.id, ncr.name from normalized_civic_resource ncr
      ) sub;`);
}, 60_000);
afterAll(() => database.close());

it("keeps real offices and leaves out rows made by the extractor, deleting nothing", async () => {
  expect(await names()).toHaveLength(5);
  await database.exec(migration);
  expect(await names()).toEqual(["An office with no payload", "Basic Food (WA SNAP)", "Kelso Community Services Office"]);
  const { rows } = await database.query("select count(*)::int as stored from normalized_civic_resource");
  expect(rows).toEqual([{ stored: 4 }]);
  const options = await database.query("select reloptions from pg_class where relname = 'unified_resources'");
  expect(options.rows).toEqual([{ reloptions: ["security_invoker=true"] }]);
});

it("refuses to run twice", async () => {
  await expect(database.exec(migration)).rejects.toThrow("already filters");
});
