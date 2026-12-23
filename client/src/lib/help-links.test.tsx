import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { FIND_HELP_BY_SITUATION } from "@shared/find-help";
import { HELP_CONTACTS, HELP_LINKS, STATE_OFFICES, STATE_OFFICE_NAMES, closed_note, find_help_link, welcome_link_path } from "./help-links";

vi.mock("@/components/station-nav", () => ({ StationNav: () => null }));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
const { HelpForLinkContent } = await import("@/pages/HelpForLink");

function open_page(situation: string, search = ""): string {
  return renderToStaticMarkup(
    <Router ssrPath={`/help/${situation}`} ssrSearch={search}>
      <HelpForLinkContent situation={situation} help={find_help_link(situation)!} />
    </Router>,
  );
}

describe("Welcome help links", () => {
  it("opens help, never the bare intake, for every link on the Welcome page", () => {
    const source = readFileSync(new URL("../pages/Welcome.tsx", import.meta.url), "utf8");
    const ids = [...source.matchAll(/^ {8}id: "([a-z0-9_]+)",$/gm)].map(match => match[1]);
    expect(ids).toHaveLength(145);
    for (const id of ids) expect(welcome_link_path(id)).toMatch(/^\/(find-help\?|help\/)/);
    expect(Object.keys(HELP_LINKS).filter(id => !ids.includes(id) || id in FIND_HELP_BY_SITUATION)).toEqual([]);
  });

  it("names only offices that exist, each with a source and a way to reach it", () => {
    for (const link of Object.values(HELP_LINKS)) {
      for (const id of link.contacts) expect(HELP_CONTACTS[id], id).toBeDefined();
      for (const kind of link.state_offices) {
        expect(STATE_OFFICES[kind], kind).toBeDefined();
        expect(STATE_OFFICE_NAMES[kind], kind).toBeDefined();
      }
      expect(link.contacts).toContain("local_help");
    }
    const offices = [...Object.values(HELP_CONTACTS), ...Object.values(STATE_OFFICES).flatMap(states => Object.values(states).flatMap(list => list ?? []))];
    for (const office of offices) {
      expect(office.source).toMatch(/^https?:\/\//);
      expect(office.phone || office.web, office.name).toBeTruthy();
    }
  });

  it("draws a page with a number to call for every link", () => {
    for (const id of Object.keys(HELP_LINKS)) {
      for (const state of ["", "state=WA", "state=PR"]) expect(open_page(id, state), id).toContain('href="tel:211"');
    }
  });

  it("doesn't send other problems to a legal aid page about eviction", () => {
    for (const office of Object.values(STATE_OFFICES.legal_aid).flatMap(list => list ?? [])) expect(office.web ?? "").not.toMatch(/evict/);
  });

  it("puts the state's offices above the national ones and makes each number tappable", () => {
    const situation = Object.keys(HELP_LINKS).find(id => HELP_LINKS[id].state_offices.includes("adult_protective_services"))!;
    const page = open_page(situation, "state=NY");
    expect(page).toContain('href="tel:844-697-3505"');
    expect(page).toContain('href="tel:718-557-1399"');
    expect(page.indexOf("Who can help in New York")).toBeLessThan(page.indexOf("Who can help in any state"));
    expect(open_page(situation)).not.toContain("tel:844-697-3505");
  });

  it("says what isn't confirmed and shows the time limit", () => {
    const page = open_page("insurance_claim_denial");
    expect(page).toContain(HELP_LINKS.insurance_claim_denial.notice.replace("'", "&#x27;"));
    expect(page).toContain("Your appeal deadline.");
    expect(open_page("debt_collection_harassment")).toContain("within 30 days");
  });

  it("shows a closure only until the office opens again", () => {
    const [office] = STATE_OFFICES.legal_aid.MT ?? [];
    expect(closed_note(office, "2027-01-03")).toBe("The Montana HelpLine is closed until January 4, 2027.");
    expect(closed_note(office, "2027-01-04")).toBeNull();
    const [open_office] = STATE_OFFICES.legal_aid.WA ?? [];
    expect(closed_note(open_office, "2026-12-23")).toBeNull();
  });

  it("gives the state's own child abuse report line, or who takes reports", () => {
    expect(open_page("child_abuse_investigation", "state=WA")).toContain('href="tel:866-363-4276"');
    const county = open_page("child_abuse_investigation", "state=WY");
    expect(county).toContain("county Department of Family Services");
    expect(county).toContain('href="tel:911"');
  });

  it("shows the hotline panel once for domestic violence", () => {
    const page = open_page("domestic_violence");
    expect(page.match(/tel:\+?1?8007997233|tel:\+18007997233|tel:800-799-7233/g)).toHaveLength(1);
    expect(page).toContain("sms:88788");
  });
});
