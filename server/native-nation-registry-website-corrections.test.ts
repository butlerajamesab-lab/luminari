import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const leaders_seed = read("../supabase/migrations/20261028000055_seed_tribal_leaders.sql");
const registry_migration = read("../supabase/migrations/20261124110000_native_nation_site_capture_v1.sql");
const correction = read("../supabase/migrations/20261222120544_native_nation_registry_website_corrections.sql");

const corrections = [...correction.matchAll(/^\s+\('bia:([0-9a-f-]+)', '([^']+)', (?:'([^']+)'|null::text), '/gm)].map(
  ([, member_key, listed_url, website_url]) => ({ member_key, listed_url, website_url: website_url ?? null }),
);

type registry_row = { nation_key: string; website_url: string | null; registry_source_ref: string };

describe("the registry website corrections", () => {
  let database: PGlite;
  const rows = async () =>
    (await database.query<registry_row>(
      "select nation_key, website_url, registry_source_ref from public.native_nation_registry_v1 where nation_key like 'bia:%' order by 1",
    )).rows;

  beforeAll(async () => {
    database = new PGlite();
    await database.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.tribal_leaders (
        member_key text primary key, tribe_full_name text, website_url text, fetched_date text
      );
    `);
    for (const { member_key, listed_url } of corrections) {
      await database.query("insert into public.tribal_leaders values ($1, $1, $2, '2026-10-28')", [member_key, listed_url]);
    }
    await database.exec(`insert into public.tribal_leaders values
      ('57ddeb41-4742-46ed-816e-ffabad9ce535', 'Cowlitz Indian Tribe', 'https://www.cowlitz.org/', '2026-10-28')`);
    await database.exec(registry_migration);
  });

  afterAll(async () => {
    await database.close();
  });

  it("names 11 nations, each with the address BIA listed for it", () => {
    expect(new Set(corrections.map(row => row.member_key)).size).toBe(11);
    expect(corrections.filter(row => row.website_url === null)).toHaveLength(6);
    for (const { member_key, listed_url } of corrections) {
      const seed_row = leaders_seed.split("\n").find(line => line.startsWith(`('${member_key}'`));
      expect(seed_row).toContain(listed_url);
    }
  });

  it("corrects only those 11 and keeps the old address on the row", async () => {
    await database.exec(correction);
    const after = await rows();
    for (const { member_key, listed_url, website_url } of corrections) {
      const row = after.find(entry => entry.nation_key === `bia:${member_key}`);
      expect(row?.website_url).toBe(website_url);
      expect(row?.registry_source_ref).toContain(`BIA listed ${listed_url}`);
    }
    expect(after.find(row => row.nation_key.startsWith("bia:57ddeb41"))).toMatchObject({
      website_url: "https://www.cowlitz.org/",
      registry_source_ref: "tribal_leaders 2026-10-28",
    });
  });

  it("changes nothing when it runs again", async () => {
    const before = await rows();
    await database.exec(correction);
    expect(await rows()).toEqual(before);
  });
});
