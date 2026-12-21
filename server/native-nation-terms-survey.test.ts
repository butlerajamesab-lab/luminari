import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INSERT_CAPTURE_SQL } from "./native-nation-site-capture";
import {
  INSERT_SURVEY_SQL,
  NATION_STORED_PAGES_SQL,
  NATIONS_WITH_STORED_PAGES_SQL,
  TERMS_SURVEY_VERSION,
  find_permission_wording,
  find_terms_links,
  survey_nation,
} from "./native-nation-terms-survey";

// Real link markup, as read on 2026-12-21: the footer link on every page of
// cowlitz.org, and the menu link on chinookjustice.org. Links only; no page
// content from either site is kept here.
const COWLITZ_FOOTER_LINK = '<a href="/terms-use">Terms of Use</a>';
const CHINOOK_JUSTICE_MENU_LINK =
  '<a class="ubermenu-target ubermenu-item-layout-default ubermenu-item-layout-text_only" href="https://chinookjustice.org/terms-conditions/" tabindex="0" data-ps2id-api="true"><span class="ubermenu-target-title ubermenu-target-text">Terms &amp; Conditions</span></a>';
// The clause of the Cowlitz Indian Tribe's Terms of Use that this survey
// exists to honor (https://www.cowlitz.org/terms-use, read 2026-12-21).
const COWLITZ_TERMS_CLAUSE =
  "<p>any of the website through any automated means (including, but not limited to, use of scripts, web crawlers or screen scrapers)</p>";

describe("terms links", () => {
  it("finds the Cowlitz footer link and resolves it against the page", () => {
    expect(find_terms_links(`<footer>${COWLITZ_FOOTER_LINK}</footer>`, "https://www.cowlitz.org/our-story")).toEqual([
      { link_text: "Terms of Use", href: "https://www.cowlitz.org/terms-use" },
    ]);
  });

  it("finds the Chinook justice site menu link through its inner span and entity", () => {
    expect(find_terms_links(CHINOOK_JUSTICE_MENU_LINK, "https://chinookjustice.org/")).toEqual([
      { link_text: "Terms & Conditions", href: "https://chinookjustice.org/terms-conditions/" },
    ]);
  });

  it("does not report an ordinary navigation link", () => {
    expect(find_terms_links('<a href="/our-story">Our Story</a><a href="/contact-us">Contact Us</a>', "https://www.cowlitz.org/")).toEqual([]);
  });
});

describe("permission wording", () => {
  it("reports each phrase in the Cowlitz clause, and nothing inside a script", () => {
    const passages = find_permission_wording(`${COWLITZ_TERMS_CLAUSE}<script>var a = "web crawlers";</script>`);
    expect(passages).toHaveLength(3);
    expect(passages[0]).toContain("automated means");
  });

  it("reads a phrase split across source lines or wrapped in emphasis tags", () => {
    // The same Cowlitz clause, with the line breaks and inline tags a page can carry.
    const wrapped = "<p>through any automated\nmeans (including, but not limited to, use of scripts, <strong>web</strong> <em>crawlers</em> or screen\n  scrapers)</p>";
    expect(find_permission_wording(wrapped)).toHaveLength(3);
  });
});

describe("survey of one nation", () => {
  it("names the signal and counts every wording hit", () => {
    const survey = survey_nation("bia:57ddeb41-4742-46ed-816e-ffabad9ce535", [
      { capture_id: 11, page_role: "home", final_url: "https://www.cowlitz.org/", html: COWLITZ_FOOTER_LINK },
      { capture_id: 12, page_role: "linked", final_url: "https://www.cowlitz.org/our-story", html: COWLITZ_FOOTER_LINK },
    ]);
    expect(survey).toMatchObject({ pages_scanned: 2, home_capture_id: 11, signal: "terms_link", wording_hit_count: 0 });
    expect(survey.terms_links).toHaveLength(1);
    expect(survey_nation("x", [{ capture_id: 1, page_role: "home", final_url: null, html: COWLITZ_TERMS_CLAUSE }]).signal).toBe("wording");
    expect(survey_nation("x", [{ capture_id: 1, page_role: "home", final_url: null, html: "<p>Our Story</p>" }]).signal).toBe("none");
  });
});

describe("survey storage", () => {
  let database: PGlite;
  const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

  beforeAll(async () => {
    database = new PGlite();
    await database.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.tribal_leaders (
        member_key text primary key, tribe_full_name text, website_url text, fetched_date text
      );
      insert into public.tribal_leaders values
        ('57ddeb41-4742-46ed-816e-ffabad9ce535', 'Cowlitz Indian Tribe', 'https://www.cowlitz.org/', '2026-10-28');
    `);
    await database.exec(read("../supabase/verification/held_migrations/20261124110000_native_nation_site_capture_v1.sql"));
    await database.exec(read("../supabase/proposals/20261221_native_nation_site_terms_survey.proposal.sql"));
    await database.exec(read("../supabase/proposals/20261221_native_nation_site_terms_survey.proposal.sql"));
  });
  afterAll(async () => { await database.close(); });

  it("reads the newest stored copy of each page and stores one row per nation per run", async () => {
    const nation_key = "bia:57ddeb41-4742-46ed-816e-ffabad9ce535";
    const page = (html: string) => gzipSync(Buffer.from(html));
    for (const html of ["<p>older copy</p>", COWLITZ_FOOTER_LINK]) {
      await database.query(INSERT_CAPTURE_SQL, [
        nation_key, "https://www.cowlitz.org/", "https://www.cowlitz.org/", "home", null,
        200, "text/html", page(html), html.length, null, true, null,
      ]);
    }
    // A pause marker (no page body) is not a stored page.
    await database.query(INSERT_CAPTURE_SQL, [
      nation_key, "https://www.cowlitz.org/", null, "home", null, null, null, null, null, null, false, "paused_site_terms_of_use",
    ]);
    expect((await database.query(NATIONS_WITH_STORED_PAGES_SQL)).rows).toEqual([{ nation_key }]);
    const stored = (await database.query<{ capture_id: number; body_gzip: Uint8Array }>(NATION_STORED_PAGES_SQL, [nation_key])).rows;
    expect(stored).toHaveLength(1);
    expect(Number(stored[0].capture_id)).toBe(2);

    const run = "11111111-1111-4111-8111-111111111111";
    const row = [run, TERMS_SURVEY_VERSION, nation_key, 1, 2, "terms_link",
      JSON.stringify([{ link_text: "Terms of Use", href: "https://www.cowlitz.org/terms-use" }]), "[]", 0];
    await database.query(INSERT_SURVEY_SQL, row);
    await expect(database.query(INSERT_SURVEY_SQL, row)).rejects.toThrow();
    const kept = (await database.query<{ signal: string; href: string }>(
      "select signal, terms_links->0->>'href' as href from public.native_nation_site_terms_survey_v1",
    )).rows;
    expect(kept).toEqual([{ signal: "terms_link", href: "https://www.cowlitz.org/terms-use" }]);
  });

  it("is removed whole by its rollback, leaving the stored pages", async () => {
    await database.exec(read("../supabase/proposals/20261221_native_nation_site_terms_survey.rollback.sql"));
    const left = (await database.query<{ survey: string | null; pages: number }>(
      "select to_regclass('public.native_nation_site_terms_survey_v1')::text as survey, (select count(*)::int from public.native_nation_site_capture_v1) as pages",
    )).rows[0];
    expect(left).toEqual({ survey: null, pages: 3 });
  });
});
