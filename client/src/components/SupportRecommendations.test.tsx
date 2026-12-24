import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportEntry, SupportHelp } from "@shared/support-help";

const state = vi.hoisted(() => ({ query: {} as Record<string, unknown>, asked: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: { supportMatcher: { matchForCase: { useQuery: (...asked: unknown[]) => { state.asked(...asked); return state.query; } } } },
}));

import { CaseSupportRecommendations } from "./SupportRecommendations";

const entry = (id: number, more: Partial<SupportEntry> = {}): SupportEntry => ({
  id, name: `Office ${id}`, about: null, who_for: null, how_to_apply: null, phone: "206-723-0500", website: "https://tenantsunion.org/", email: null, place: null, ...more,
});
const HELP: SupportHelp = {
  topic: "tenant_rights", topic_known: true, state: { code: "WA", name: "Washington" },
  start_with: [],
  state_help: [{ label: "Free legal help", entries: [entry(1), entry(2, { place: "Seattle" }), entry(3), entry(4)] }],
  federal_help: [{ label: "Free legal help", entries: [entry(9)] }],
  nothing_for: ["Housing and help with rent"],
  unconfirmed_for: [],
  find_help_path: "/find-help?problem=housing_violation&state=WA",
};
const show = (query: Record<string, unknown>) => {
  state.query = { data: undefined, isLoading: false, isError: false, refetch: vi.fn(), ...query };
  return renderToStaticMarkup(<Router ssrPath="/guide/7"><CaseSupportRecommendations caseId={7} /></Router>).replaceAll("&amp;", "&").replaceAll("&#x27;", "'");
};

beforeEach(() => state.asked.mockClear());

describe("Support Resources For You", () => {
  it("asks for the case it is shown on", () => {
    show({ data: HELP });
    expect(state.asked).toHaveBeenCalledWith({ caseId: 7 }, expect.objectContaining({ enabled: true }));
  });

  it("keeps the state's help apart from nationwide help, with numbers a person can tap", () => {
    const page = show({ data: HELP });
    expect(page.indexOf("In Washington")).toBeLessThan(page.indexOf("Anywhere in the country"));
    expect(page).toContain('href="tel:+12067230500"');
    expect(page).toContain("Serves Seattle");
    expect(page).toContain("Show 1 more");
    expect(page).not.toContain("Office 4");
    expect(page).toContain("nothing on file in Washington for: Housing and help with rent");
    expect(page).toContain('href="/find-help?problem=housing_violation&state=WA"');
  });

  it("puts the offices that take the complaint above everything else", () => {
    const start_with = [{ label: "Job discrimination complaints", entries: [entry(21, { place: "the whole country" }), entry(22, { place: "Washington" })] }];
    const page = show({ data: { ...HELP, start_with } });
    const order = ["Start here", "Office 21", "Serves the whole country", "Office 22", "Serves Washington", "In Washington", "Anywhere in the country"].map(words => page.indexOf(words));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(show({ data: HELP })).not.toContain("Start here");
    expect(show({ data: { ...HELP, start_with, state_help: [], federal_help: [] } })).toContain("We haven't checked every number");
  });

  it("shows no percent, rank or crisis label", () => {
    expect(show({ data: HELP })).not.toMatch(/\d%|crisis|priority|matched/i);
  });

  it("links to the topic's own page of offices, on the case's state, and to Find Help when it has none", () => {
    for (const topic of ["tribal_housing", "lgbtq_housing_discrimination", "lgbtq_healthcare_denial", "parental_rights_termination", "guardianship_abuse", "elder_financial_exploitation", "tax_dispute", "securities_fraud"]) {
      const page = show({ data: { ...HELP, topic } });
      expect(page, topic).toContain(`href="/help/${topic}?state=WA"`);
      expect(page, topic).toContain("See who to call: ");
    }
    // Find Help holds checked steps for these, so they go there.
    for (const topic of ["lgbtq_workplace_harassment", "tenant_rights", "not_a_topic", null]) {
      expect(show({ data: { ...HELP, topic } }), String(topic)).toContain(`href="${HELP.find_help_path}"`);
    }
  });

  it("says so when nothing was found, when it fails, and when the topic or state is unknown", () => {
    const empty = { ...HELP, state_help: [], federal_help: [] };
    expect(show({ data: { ...empty, nothing_for: ["Free legal help"] } })).toContain("nothing on file in Washington for: Free legal help");
    const unconfirmed = show({ data: { ...empty, nothing_for: [], unconfirmed_for: ["Free legal help"] } });
    expect(unconfirmed).toContain("have a confirmed number yet in Washington for: Free legal help");
    expect(unconfirmed).not.toContain("nothing on file");
    expect(show({ data: { ...empty, topic_known: false, nothing_for: [] } })).toContain("We don't have a list for this kind of problem yet");
    expect(show({ data: { ...empty, state: null } })).toContain("This case has no state set");
    const failed = show({ isError: true });
    expect(failed).toContain("We couldn't load this list. Your case is saved");
    expect(failed).toContain("Try again");
    for (const page of [show({ data: empty }), failed]) expect(page).toContain('href="/find-help');
  });
});
