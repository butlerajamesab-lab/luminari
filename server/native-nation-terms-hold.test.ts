import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NEXT_NATION_SQL } from "./native-nation-site-capture";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const registry_migration = read("../supabase/verification/held_migrations/20261124110000_native_nation_site_capture_v1.sql");
const hold_migration = read("../supabase/proposals/20261221_native_nation_site_terms_hold.proposal.sql");
const hold_rollback = read("../supabase/proposals/20261221_native_nation_site_terms_hold.rollback.sql");
const hold_seed = read("../supabase/proposals/20261221_native_nation_site_terms_hold.seed.sql");

const COWLITZ = "bia:57ddeb41-4742-46ed-816e-ffabad9ce535";
const AGDAAGUX = "bia:2f4a48ba-eb3b-493a-ab0d-4975d52360b9";

// The seed's own row for the Cowlitz Indian Tribe, lifted from the file so the
// test holds exactly what goes live.
const cowlitz_seed_row = hold_seed.split("\n").find(line => line.includes(COWLITZ));

const next_nation = async (database: PGlite) =>
  (await database.query<{ nation_key: string }>(NEXT_NATION_SQL)).rows[0]?.nation_key ?? null;

describe("the seed", () => {
  it("holds 38 registry rows, each once, in the three classes", () => {
    const rows = [...hold_seed.matchAll(/^\s+\('(bars_scripted_access|bars_copying|terms_unread)', '(bia:[0-9a-f-]+)',/gm)];
    expect(rows).toHaveLength(38);
    expect(new Set(rows.map(row => row[2])).size).toBe(38);
    const by_class = (name: string) => rows.filter(row => row[1] === name).length;
    expect([by_class("bars_scripted_access"), by_class("bars_copying"), by_class("terms_unread")]).toEqual([6, 16, 16]);
    expect(cowlitz_seed_row).toContain("'bars_scripted_access'");
  });
});

describe("the capture worker's selection", () => {
  let database: PGlite;

  beforeAll(async () => {
    database = new PGlite();
    // Three real BIA directory rows: Agdaagux and Cowlitz as stored in the
    // live registry (2026-12-21), Akiak as stored on 2026-10-28.
    await database.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.tribal_leaders (
        member_key text primary key, tribe_full_name text, website_url text, fetched_date text
      );
      insert into public.tribal_leaders values
        ('2f4a48ba-eb3b-493a-ab0d-4975d52360b9', 'Agdaagux Tribe of King Cove', 'https://agdaagux.com/', '2026-10-28'),
        ('akiak', 'Akiak Native Community', 'www.akiaknativecommunity.com', '2026-10-28'),
        ('57ddeb41-4742-46ed-816e-ffabad9ce535', 'Cowlitz Indian Tribe', 'https://www.cowlitz.org/', '2026-10-28');
    `);
    await database.exec(registry_migration);
  });

  afterAll(async () => {
    await database.close();
  });

  it("reads no site at all while the hold list is missing", async () => {
    await expect(database.query(NEXT_NATION_SQL)).rejects.toThrow(/native_nation_site_terms_hold_v1/);
  });

  it("never selects a nation with an open hold", async () => {
    await database.exec(hold_migration);
    await database.exec(hold_migration);
    await database.exec(`
      insert into public.native_nation_site_terms_hold_v1
        (hold_class, nation_key, terms_url, terms_wording, evidence_ref)
      values ${cowlitz_seed_row!.trim().replace(/,$/, "")};
    `);
    const selected: string[] = [];
    for (let step = 0; step < 4; step += 1) {
      const nation_key = await next_nation(database);
      if (!nation_key) break;
      selected.push(nation_key);
      await database.query(
        `insert into public.native_nation_site_capture_v1
           (nation_key, requested_url, page_role, robots_allowed) values ($1, 'https://example.invalid/', 'home', true)`,
        [nation_key],
      );
    }
    expect(selected).toContain(AGDAAGUX);
    expect(selected).toContain("bia:akiak");
    expect(selected).not.toContain(COWLITZ);
  });

  it("allows one open hold per nation and keeps the hold private", async () => {
    await expect(database.exec(`
      insert into public.native_nation_site_terms_hold_v1 (hold_class, nation_key, evidence_ref)
      values ('terms_unread', '${COWLITZ}', 'second open hold');
    `)).rejects.toThrow();
    const access = (await database.query<{ rls: boolean; anon_can_read: boolean; service_can_read: boolean }>(`
      select (select relrowsecurity from pg_class where oid = 'public.native_nation_site_terms_hold_v1'::regclass) as rls,
        has_table_privilege('anon', 'public.native_nation_site_terms_hold_v1', 'select') as anon_can_read,
        has_table_privilege('service_role', 'public.native_nation_site_terms_hold_v1', 'select') as service_can_read
    `)).rows[0];
    expect(access).toEqual({ rls: true, anon_can_read: false, service_can_read: false });
  });

  it("selects the nation again only after its hold is released, and keeps the record", async () => {
    await database.exec(`
      update public.native_nation_site_terms_hold_v1
         set released_at = now(), release_note = 'test release'
       where nation_key = '${COWLITZ}' and released_at is null;
    `);
    expect(await next_nation(database)).toBe(COWLITZ);
    const kept = (await database.query<{ n: number }>(
      `select count(*)::int as n from public.native_nation_site_terms_hold_v1 where nation_key = $1`, [COWLITZ],
    )).rows[0].n;
    expect(kept).toBe(1);
  });

  it("rolls back to no hold list, which again stops every read", async () => {
    await database.exec(hold_rollback);
    await expect(database.query(NEXT_NATION_SQL)).rejects.toThrow(/native_nation_site_terms_hold_v1/);
  });
});
