import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";

const page = vi.hoisted(() => ({ first: new Map<unknown, unknown>(), answers: {} as Record<string, any>, asked: [] as Array<{ name: string; input: any }> }));
const WORDS = "My made-up landlord kept my security deposit";

// Both pages open before anything is typed; start them just after a search instead.
vi.mock("react", async original => {
  const react = await original<typeof import("react")>();
  const useState = (first: unknown) => react.useState(page.first.has(first) ? page.first.get(first) : first);
  return { ...react, useState, default: { ...react, useState } };
});
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/contexts/CaseContext", () => ({ useCase: () => ({ currentCase: null, currentCaseId: null, cases: [], setCurrentCaseId() {} }) }));
vi.mock("@tanstack/react-query", async original => ({
  ...await original<typeof import("@tanstack/react-query")>(), useQueryClient: () => ({ invalidateQueries() {} }),
}));
vi.mock("@/lib/typed-words", () => ({ use_handed_words: () => WORDS, hand_over_words() {} }));
vi.mock("@/components/benefits/BenefitsResourceSections", () => ({ Benefits_directory_categories: () => null, Benefits_resource_sections: () => null }));
vi.mock("@/components/benefits/BenefitsCascadeNavigator", () => ({ Benefits_case_actions: () => null, Benefits_cascade_navigator: () => null }));
vi.mock("@/components/benefits/BenefitsRegistryPrograms", () => ({ default: () => null }));
vi.mock("@/components/NextStepBar", () => ({ NextStepBar: () => null }));
vi.mock("@/components/CommitToCase", () => ({ FlagArea: () => null }));
vi.mock("@/lib/trpc", () => {
  const call = (name: string) => ({
    _def: () => ({ path: name.split(".") }),
    useQuery: (input: any, options?: any) => {
      if (options?.enabled !== false) page.asked.push({ name, input });
      return { isLoading: false, isError: false, error: null, data: undefined, refetch() {}, ...page.answers[name] };
    },
    useMutation: () => ({ mutate() {}, isPending: false }),
  });
  return { trpc: new Proxy({}, { get: (_group, group: string) => new Proxy({}, { get: (_call, key: string) => call(`${group}.${key}`) }) }) };
});

import { match_story_to_find_help } from "../../../server/story-find-help";
import BenefitsNavigator from "./BenefitsNavigator";
import CaseResolutionLens from "./CaseResolutionLens";

const benefits = () => renderToStaticMarkup(<Router ssrPath="/benefits"><BenefitsNavigator /></Router>);
const resolve = () => renderToStaticMarkup(<Router ssrPath="/resolve"><CaseResolutionLens /></Router>);

beforeEach(() => { page.first = new Map(); page.asked = []; page.answers = { "benefits.statesWithOverlays": { data: ["WA"] } }; });

describe("when nothing clearly fits, the page says so and offers Find Help", () => {
  it("Benefits", () => {
    page.answers["benefits.match"] = { data: [] };
    page.answers["lighthouseFindHelp.for_story"] = { data: match_story_to_find_help([WORDS]) };
    const html = benefits();
    expect(page.asked).toContainEqual({ name: "lighthouseFindHelp.for_story", input: { story: WORDS } });
    expect(html).toContain("We don&#x27;t have a program that clearly fits what you wrote");
    expect(html).toContain("Who can help with this");
    expect(html).not.toContain("% match");
  });

  it("Benefits, when the search didn't finish, doesn't call it nothing", () => {
    page.answers["benefits.match"] = { isError: true };
    const html = benefits();
    expect(html).toContain("The search didn&#x27;t finish");
    expect(html).toContain("Search again");
    expect(html).not.toContain("clearly fits");
  });

  it("What to File and Where", () => {
    page.first.set("problem", "claims");
    page.answers["dualLens.get_claims"] = { data: { matches: [] } };
    const html = resolve();
    expect(html).toContain("We don&#x27;t have a legal topic that clearly fits what you wrote");
    expect(html).toContain("Who can help with this");
  });
});

it("a link to Find Help carries the problem and the state, never the words", () => {
  const words = "My made-up landlord locked me out in Tacoma, Washington";
  const match = match_story_to_find_help([words]);
  expect(JSON.stringify(match)).not.toMatch(/made-up|landlord|Tacoma/);
  page.answers["benefits.match"] = { data: [] };
  page.answers["lighthouseFindHelp.for_story"] = { data: match };
  const links = benefits().match(/href="[^"]*find-help[^"]*"/g) ?? [];
  expect(links).toContain('href="/find-help?problem=housing_violation&amp;state=WA"');
  for (const link of links) expect(link).not.toMatch(/made-up|landlord|locked|Tacoma/);
});
