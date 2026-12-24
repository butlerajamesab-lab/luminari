import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";

const lookups = vi.hoisted(() => ({ facts: {} as object, overview: {} as object, options: [] as unknown[] }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    canonicalCore: {
      discoveryFacts: { useQuery: (_input: unknown, options: unknown) => { lookups.options.push(options); return lookups.facts; } },
      discovery_overview: { useQuery: (_input: unknown, options: unknown) => { lookups.options.push(options); return lookups.overview; } },
    },
  },
}));
vi.mock("@/components/station-nav", () => ({ StationNav: () => null }));
import DiscoverBenefits, { NoSearchAnswer } from "./DiscoverBenefits";

const WAITING = { isLoading: true, isFetching: true };
const FAILED = { error: { message: "canonical_core_x query timed out after 8000ms", data: { code: "INTERNAL_SERVER_ERROR" } }, isLoading: false, isFetching: false };
const answer = (data: object) => ({ data, isLoading: false, isFetching: false });
const FACT = { fact_id: "1", title: "Made-up food shelf", body: "Open Mondays." };
const OVERVIEW = answer({ categories: [{ category: "food", count: 1 }], summary: { total: 1, verified: 1, jurisdictions: 1, source_lanes: 1 } });

const page = () => renderToStaticMarkup(<Router ssrPath="/discover"><DiscoverBenefits /></Router>);
const notice = (error: unknown, by_state = false) =>
  renderToStaticMarkup(<Router ssrPath="/discover"><NoSearchAnswer error={error} by_state={by_state} on_retry={() => undefined} /></Router>);

describe("Discover when a search has no answer", () => {
  beforeEach(() => { lookups.options = []; });

  it("says it didn't finish and points to Find Help, and never says nothing was found", () => {
    Object.assign(lookups, { facts: FAILED, overview: FAILED });
    const html = page();
    expect(html).toContain("The search didn&#x27;t finish.");
    expect(html).toContain('href="/find-help"');
    expect(html).toContain("The categories didn&#x27;t load.");
    expect(html).not.toMatch(/No matching facts|\b0 (matching facts|categories)/);
    expect(html).not.toContain("canonical_core_x");
  });

  it("doesn't show the last search's results under a search that failed", () => {
    Object.assign(lookups, { facts: { ...FAILED, data: { items: [FACT], total: 1, daily: FACT } }, overview: OVERVIEW });
    expect(page()).not.toContain("Made-up food shelf");
  });

  it("counts nothing while it is still searching", () => {
    Object.assign(lookups, { facts: WAITING, overview: WAITING });
    const html = page();
    expect(html).toContain("Searching…");
    expect(html).not.toMatch(/No matching facts|\b0 (matching facts|categories)/);
  });

  it("shows results without waiting for the counts", () => {
    Object.assign(lookups, { facts: answer({ items: [FACT], total: 1, daily: FACT }), overview: WAITING });
    const html = page();
    expect(html).toContain("1 matching fact<");
    expect(html).toContain("Made-up food shelf");
    expect(html).toContain("Counting the categories.");
    // Each goes by itself, once. In a shared request the quick answer waits for the slow one.
    expect(lookups.options).toEqual([1, 2].map(() => ({ trpc: { context: { alone: true } }, retry: false })));
  });

  it("says that nothing matched only when the search finished", () => {
    Object.assign(lookups, { facts: answer({ items: [], total: 0, daily: null }), overview: OVERVIEW });
    const html = page();
    expect(html).toContain("No matching facts");
    expect(html).toContain('href="/find-help"');
    expect(html).not.toContain("didn&#x27;t finish");
  });

  it("asks a signed-out person to sign in, and says nothing about a slow search", () => {
    const html = notice({ data: null, meta: { responseJSON: { error: "invite_only_sign_in_required" } } });
    expect(html).toContain("You need to be signed in");
    expect(html).not.toContain("didn&#x27;t finish");
    expect(html).not.toContain("Try again");
  });

  it("offers all places when the search was for one state", () => {
    expect(notice(FAILED.error, true)).toContain("Searching all places is quicker.");
    expect(notice(FAILED.error)).not.toContain("Searching all places");
  });
});
