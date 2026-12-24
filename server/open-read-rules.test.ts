import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_REFERENCE_TABLES } from "../shared/public-reference-tables";
import { find_openings, holds_to_own_rows } from "./open-read-rules";

const FOLDER = "supabase/migrations";
/** The last migration from before this check. Those have already run. */
const LAST_UNCHECKED = "20261222190424";
const UNCHECKED = 690;

const opened = (sql: string, named = {}) => find_openings(sql, named).map(opening => opening.table);

describe("a migration that opens a table", () => {
  it.each([
    ["a rule for everyone signed in", "create policy p on public.made_up for select to authenticated using (true);"],
    ["a rule that names nobody, which means everybody", "CREATE POLICY \"Anyone\" ON made_up USING ((true));"],
    ["a rule for visitors, over several lines", "create policy p\n on public.made_up\n for select\n to service_role, anon\n using ( true );"],
    ["a rule that only asks whether someone is signed in", "create policy p on made_up for select using (auth.role() = 'authenticated');"],
    ["a rule that looks at the row and not the person", "create policy p on made_up for select to authenticated using (status = 'active');"],
    ["reading held to the person, writing open", "create policy p on made_up to authenticated using (auth.uid() = owner_id) with check (true);"],
    ["a changed rule", "alter policy p on made_up using (true);"],
    ["a changed rule given to everyone", "alter policy p on made_up to authenticated;"],
    ["rules turned off", "alter table only public.made_up disable row level security;"],
    ["permission without a rule", "grant select on table public.made_up to anon, authenticated;"],
    ["a view", "create view made_up as select 1; grant all on made_up to authenticated;"],
    ["a rule inside a block", "do $$ begin execute 'create policy p on public.made_up for select to anon using (true)'; end $$;"],
    ["a rule that only asks whether there is a person", "create policy p on made_up to authenticated using (auth.uid() is not null);"],
    ["a rule that only asks for the signed-in role", "create policy p on made_up to authenticated using ((auth.jwt() ->> 'role') = 'authenticated');"],
    ["own rows, or any row", "create policy p on made_up to authenticated using (auth.uid() = owner_id or true);"],
    ["own rows, or rows of a kind", "create policy p on made_up to authenticated using (auth.uid() = owner_id or status = 'open');"],
    ["a name with dashes in it", "create policy \"a -- b\" on made_up using (true);"],
    ["a quoted name", "create policy p on \"public\".\"made_up\" for select to public using (true);"],
  ])("is found: %s", (_what, sql) => {
    expect(opened(sql)).toEqual(["made_up"]);
    expect(opened(sql, { made_up: "Made-up public reference." })).toEqual([]);
  });

  it("is found when the table's name is filled in as it runs, even if one is on the list", () => {
    expect(opened("do $$ begin execute format('create policy p on public.%I for select to authenticated using (true)', t); end $$;", { made_up: "x" })).toEqual(["%i"]);
    expect(find_openings("do $$ begin execute 'create policy p on public.' || t || ' for select using (true)'; end $$;", {})).toHaveLength(1);
    expect(find_openings("grant select on all tables in schema public to authenticated;", {})).toHaveLength(1);
    expect(find_openings("alter default privileges in schema public grant select on tables to anon;", {})).toHaveLength(1);
  });

  it("is found when its own-rows rule was never turned on", () => {
    const rule = "create table made_up (owner_id uuid); create policy p on made_up to authenticated using (auth.uid() = owner_id); grant select on made_up to authenticated;";
    expect(find_openings(rule, {})).toEqual([{ table: "made_up", why: "A rule does nothing until row level security is on. Turn it on in the same migration." }]);
    expect(opened(`${rule} alter table public.made_up enable row level security;`)).toEqual([]);
    expect(opened(`${rule} alter table some_other enable row level security;`)).toEqual(["made_up"]);
  });
});

it.each([
  "auth.uid() = owner_id",
  "((select auth.uid()) = owner_id)",
  "( SELECT auth.uid() AS uid) = made_up.owner_id",
  "owner_id = (auth.uid())::text",
  "(auth.jwt() ->> 'sub') = open_id",
  "email = (select auth.jwt() ->> 'email')",
  "auth.uid() = owner_id and status = 'open'",
  "is_live and (auth.uid() = owner_id) and (kind = 'a' or kind = 'b')",
])("holds a person to their own rows: %s", condition => expect(holds_to_own_rows(condition)).toBe(true));

it.each([
  "auth.uid() is not null",
  "auth.uid() = auth.uid()",
  "auth.uid() <> owner_id",
  "not (auth.uid() = owner_id)",
  "auth.uid() = '00000000-0000-0000-0000-000000000000'",
  "auth.jwt() ->> 'role' = role",
  "(auth.uid() = owner_id) or true",
  "(auth.uid() = owner_id or is_live) and kind = 'a'",
  "kind = '' or auth.uid() = owner_id or name = ''",
  "case when a and auth.uid() = owner_id and b then true else true end",
  "exists (select 1 from members where members.person_id = auth.uid())",
  "coalesce(auth.uid() = owner_id, true)",
])("doesn't hold a person to their own rows: %s", condition => expect(holds_to_own_rows(condition)).toBe(false));

it.each([
  ["the server's own rule", "create policy p on made_up to service_role using (true) with check (true);"],
  ["a rule that refuses", "create policy p on made_up to authenticated, anon using (false) with check (false);"],
  ["a rule for a person's own rows, with the permission it needs", "create policy p on made_up for select to authenticated using ((select auth.uid()) = owner_id); alter table made_up enable row level security; grant select on made_up to authenticated;"],
  ["a rule that only narrows", "create policy p on made_up as restrictive to authenticated using (is_live);"],
  ["taking a rule away", "drop policy if exists p on made_up; revoke all on made_up from anon, authenticated;"],
  ["permission for the server", "grant select, insert on made_up to service_role;"],
  ["permission to run a function", "grant execute on function made_up(text) to authenticated; grant usage on schema public to anon;"],
  ["words in a comment", "-- create policy p on made_up using (true);\n/* grant select on made_up to anon; */ select 1;"],
])("leaves alone %s", (_what, sql) => expect(opened(sql)).toEqual([]));

it("no new migration opens a table that isn't named as public reference", () => {
  const files = readdirSync(FOLDER).filter(file => file.endsWith(".sql")).sort();
  const checked = files.filter(file => file.slice(0, LAST_UNCHECKED.length) > LAST_UNCHECKED);
  for (const file of checked) {
    const found = find_openings(readFileSync(join(FOLDER, file), "utf8"), PUBLIC_REFERENCE_TABLES);
    expect(found, `${file}: hold the rule to the person's own rows, or name the table in shared/public-reference-tables.ts`).toEqual([]);
  }
  // A new migration dated before the check would slip past it.
  expect(files.length - checked.length).toBe(UNCHECKED);
});

it("every table on the list says why it is public", () => {
  for (const [table, why] of Object.entries(PUBLIC_REFERENCE_TABLES)) {
    expect(table).toMatch(/^[a-z_][a-z0-9_]*$/);
    expect(why.length, table).toBeGreaterThan(20);
  }
});
