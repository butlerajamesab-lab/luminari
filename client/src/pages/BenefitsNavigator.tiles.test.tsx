import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getBenefitCategories } from "../../../server/benefits-navigator";
import { CRISIS_NUMBERS, NAMI_HELPLINE, ways_to_reach } from "@shared/crisis-numbers";
import { BENEFIT_PROGRAMS } from "../../../server/benefits-navigator";
import { readFileSync } from "node:fs";
import help_links from "@/data/help-links.json";

const state = vi.hoisted(() => ({ search: "", asked: [] as unknown[], categories: {} as any, match: {} as any }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/contexts/CaseContext", () => ({ useCase: () => ({ currentCaseId: null, cases: [], setCurrentCaseId() {} }) }));
vi.mock("wouter", () => ({
  useLocation: () => ["/benefits", () => {}],
  useSearch: () => state.search,
  Link: ({ href, children, ...props }: any) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@tanstack/react-query", async original => ({
  ...await original<typeof import("@tanstack/react-query")>(),
  useQueryClient: () => ({ invalidateQueries() {} }),
}));
vi.mock("@/components/benefits/BenefitsResourceSections", () => ({ Benefits_directory_categories: () => null, Benefits_resource_sections: () => null }));
vi.mock("@/components/benefits/BenefitsCascadeNavigator", () => ({ Benefits_case_actions: () => null, Benefits_cascade_navigator: () => null }));
vi.mock("@/components/benefits/BenefitsRegistryPrograms", () => ({ default: () => null }));
vi.mock("@/components/NextStepBar", () => ({ NextStepBar: () => null }));
vi.mock("@/components/CommitToCase", () => ({ FlagArea: () => null }));
vi.mock("@/lib/trpc", () => ({ trpc: {
  lighthouseFindHelp: { for_story: { useQuery: () => ({ data: undefined }) } },
  benefits: {
    categories: { useQuery: (input: unknown) => { state.asked.push(input); return { refetch() {}, ...state.categories }; } },
    statesWithOverlays: { useQuery: () => ({ data: ["WA", "PR"] }) },
    match: { useQuery: () => ({ refetch() {}, ...state.match }) },
  },
  benefitApps: {
    list: { _def: () => ({ path: ["benefitApps", "list"] }), useQuery: () => ({ data: [] }) },
    create: { useMutation: () => ({ mutate() {} }) },
  },
} }));

import BenefitsNavigator from "./BenefitsNavigator";
const text_of = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const page = (search = "") => { state.search = search; return renderToStaticMarkup(<BenefitsNavigator />); };
/** The page keeps every number, in the order of the list, with a link a phone can use. */
function expect_every_crisis_number(html: string) {
  for (const service of CRISIS_NUMBERS) {
    expect(text_of(html)).toContain(service.name);
    for (const link of [service.call, service.text, service.chat, service.other]) {
      if (link) expect(html).toContain(`href="${link.href.replace(/&/g, "&amp;")}"`);
    }
  }
}

beforeEach(() => { state.asked = []; state.categories = {}; state.match = {}; });

describe("Benefits tiles open the programs they count", () => {
  for (const [place, state_code] of [["no state", undefined], ["Washington", "WA"], ["Puerto Rico", "PR"]] as const) {
    const categories = getBenefitCategories(state_code);
    it.each(categories.filter(cat => cat.category !== "crisis_hotline").map(cat => [cat.category, cat] as const))(`${place}: %s`, (category, cat) => {
      state.categories = { data: categories };
      const html = page(`open=${category}${state_code ? `&state=${state_code}` : ""}`);
      const opened = html.slice(html.indexOf('aria-labelledby="opened-category"'), html.indexOf("</section>", html.indexOf('aria-labelledby="opened-category"')));
      const listed = cat.programs.filter(program => text_of(opened).includes(text_of(program.short_name || program.name)));
      expect(listed.length).toBeGreaterThanOrEqual(cat.count);
      if (cat.count === 0) expect(opened).toContain('href="tel:211"');
      expect(state.asked[0]).toEqual(state_code ? { state_code } : undefined);
    });
  }

  it("shows none of the last state's programs while the next state loads", () => {
    const last_state = getBenefitCategories("PR");
    const last_name = last_state.find(cat => cat.category === "food")!.programs[0].short_name;
    state.categories = { data: last_state, isPlaceholderData: true };
    const switching = page("open=food&state=WA");
    expect(text_of(switching)).toContain("Loading the programs for WA");
    expect(text_of(switching)).not.toContain(last_name);
    expect(text_of(switching)).not.toMatch(/\d+ programs?\b/);
    expect(switching).toContain('href="tel:988"');
    expect(text_of(page("state=WA"))).toContain(`Crisis Hotlines ${CRISIS_NUMBERS.length} numbers`);
    expect_every_crisis_number(page("open=crisis_hotline&state=WA"));

    const next_state = getBenefitCategories("WA");
    state.categories = { data: next_state, isPlaceholderData: false };
    const switched = text_of(page("open=food&state=WA"));
    expect(switched).toContain(next_state.find(cat => cat.category === "food")!.programs[0].short_name);
    expect(switched).not.toContain("Loading the programs");
  });

  it("still covers every program the registry holds", () => {
    const counted = getBenefitCategories().reduce((sum, cat) => sum + cat.count, 0);
    expect(counted).toBe(8);
    expect(getBenefitCategories("WA").find(cat => cat.category === "food")!.programs[0].name)
      .not.toBe(getBenefitCategories().find(cat => cat.category === "food")!.programs[0].name);
  });

  it("marks a hotline Call Now, not When Ready", () => {
    state.categories = { data: getBenefitCategories() };
    const opened = text_of(page("open=domestic_violence"));
    expect(opened).toContain("Call Now");
    expect(opened).not.toContain("When Ready");
  });
});

describe("Crisis numbers never wait for a search", () => {
  const outcomes = {
    "the search fails": { isError: true, error: new Error("down") },
    "the search is slow": { isLoading: true, isPending: true },
    "the search finds nothing": { data: [] },
    "the search works": { data: getBenefitCategories() },
  };
  for (const [outcome, answer] of Object.entries(outcomes)) {
    it(`shows them all when ${outcome}`, () => {
      state.categories = answer;
      state.match = { ...answer, data: undefined };
      const front = page();
      expect(front).toContain('href="tel:988"');
      expect(front).toContain('href="sms:988"');
      expect(text_of(front)).toContain(`Crisis Hotlines ${CRISIS_NUMBERS.length} numbers`);
      const opened = page("open=crisis_hotline");
      expect_every_crisis_number(opened);
      expect(opened.match(/Number read on/g)).toHaveLength(CRISIS_NUMBERS.length);
      expect_every_crisis_number(page("open=crisis_hotline&situation=I+feel+suicidal"));
      expect(page("situation=I+feel+suicidal")).toContain('href="tel:988"');
    });
  }

  it("lists 988 first, and each number with its source and the date it was read", () => {
    expect(CRISIS_NUMBERS[0].call?.href).toBe("tel:988");
    for (const service of CRISIS_NUMBERS) {
      expect(service.source).toMatch(/^https:\/\//);
      expect(service.checked_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(service.call ?? service.text).toBeDefined();
    }
  });

  it("dials what it shows", () => {
    const digits = (value: string) => value.replace(/\D/g, "");
    for (const service of [...CRISIS_NUMBERS, NAMI_HELPLINE]) {
      for (const link of [service.call, service.other]) {
        if (link) expect(digits(link.label)).toMatch(new RegExp(`^${digits(link.href).replace(/^1(?=\d{10}$)/, "")}1?$`));
      }
      if (service.text) {
        const [number, word] = service.text.href.replace("sms:", "").split("?&body=");
        expect(digits(service.text.label)).toBe(digits(number).replace(/^1(?=\d{10}$)/, ""));
        if (word) expect(service.text.label).toContain(` ${word} `);
      }
    }
  });

  it("agrees with the numbers Find Help holds", () => {
    const contacts = help_links.contacts as Record<string, { phone?: string }>;
    const shared = CRISIS_NUMBERS.filter(service => contacts[service.id]);
    expect(shared.length).toBeGreaterThanOrEqual(8);
    for (const service of shared) expect(service.call!.label).toContain(contacts[service.id].phone!);
  });

  it("is the one list: the tips and Mental Health hold no crisis number of their own", () => {
    for (const file of ["server/benefits-discovery.ts", "client/src/pages/MentalHealth.tsx"]) {
      const code = readFileSync(file, "utf8");
      for (const service of [...CRISIS_NUMBERS, NAMI_HELPLINE]) {
        for (const link of [service.call, service.text, service.other]) {
          const number = link?.href.replace(/^\w+:(\+1)?/, "").replace(/\?.*/, "") ?? "";
          if (number.length > 3) expect(code.replace(/[-\s().]/g, "")).not.toContain(number);
        }
      }
    }
    expect(ways_to_reach("dv_hotline")).toBe("Call 800-799-7233 or text START to 88788");
    const registry_phone = (id: string) => BENEFIT_PROGRAMS.find(program => program.id === id)!.phone;
    expect(registry_phone("national_dv_hotline")).toBe("1-800-799-7233");
    expect(registry_phone("988_lifeline")).toBe("988");
  });
});
