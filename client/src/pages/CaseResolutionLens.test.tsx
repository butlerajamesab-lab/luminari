import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";

const page = vi.hoisted(() => ({
  step: "action",
  case: { id: 7, name: "Made-up case" } as { id: number; name: string } | null,
  asked: [] as Array<{ name: string; input: any; enabled: boolean }>,
  answers: {} as Record<string, any>,
}));

// The page always opens on its first step; start it on the step under test instead.
vi.mock("react", async original => {
  const react = await original<typeof import("react")>();
  const useState = (first: unknown) => react.useState(first === "problem" ? page.step : first);
  return { ...react, useState, default: { ...react, useState } };
});
vi.mock("@/contexts/CaseContext", () => ({
  useCase: () => ({ currentCase: page.case, currentCaseId: page.case?.id ?? null, cases: page.case ? [page.case] : [], setCurrentCaseId: vi.fn(), isLoading: false }),
}));
vi.mock("@/lib/trpc", () => {
  const call = (name: string) => ({
    useQuery: (input: any, options?: any) => {
      const enabled = options?.enabled ?? true;
      page.asked.push({ name, input, enabled });
      return { isLoading: false, error: null, data: undefined, refetch: vi.fn(), ...page.answers[name] };
    },
    useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  });
  const group = (name: string) => new Proxy({}, { get: (_target, key: string) => call(`${name}.${key}`) });
  return { trpc: new Proxy({}, { get: (_target, key: string) => group(key) }) };
});

import CaseResolutionLens from "./CaseResolutionLens";
import { EVIDENCE_NOT_SAVED_MESSAGE } from "@shared/case-evidence";

const asked = (name: string) => page.asked.filter(entry => entry.name === name && entry.enabled);
const open_page = () => renderToStaticMarkup(<Router ssrPath="/resolve"><CaseResolutionLens /></Router>);
const NOT_WORKING = "This part isn&#x27;t working yet. Your case is saved.";

beforeEach(() => {
  page.asked = [];
  page.case = { id: 7, name: "Made-up case" };
  page.answers = {
    "dualLens.get_next_action": { data: { actions: [], deadline_assessment: { message: "Ask an office." } } },
    "cases.getInterpretation": { error: { data: { code: "PRECONDITION_FAILED" }, message: "BLOCKED" } },
  };
});

describe("the last step, Get My Next Action", () => {
  beforeEach(() => { page.step = "action"; });

  it("opens, asking about the page's own case", () => {
    const markup = open_page();
    expect(markup).toContain("Start New Resolution");
    expect(markup).toContain(NOT_WORKING);
    expect(asked("cases.getInterpretation").map(entry => entry.input)).toEqual([{ caseId: 7 }]);
  });

  it("opens for a person with no case, and asks about none", () => {
    page.case = null;
    expect(open_page()).toContain("Start New Resolution");
    expect(asked("cases.getInterpretation")).toEqual([]);
  });
});

describe("the proof step", () => {
  it("says evidence can't be saved yet, and has nowhere to add it", () => {
    page.step = "proof";
    page.answers["dualLens.get_proof_checklist"] = { data: { frameworks: [{ id: 1, claim_type: "wage_theft", elements_of_proof: ["You did the work"] }] } };
    const markup = open_page();
    expect(markup).toContain(EVIDENCE_NOT_SAVED_MESSAGE.replaceAll("'", "&#x27;"));
    expect(markup).toContain("You did the work");
    expect(markup).not.toMatch(/Add Evidence|Your Evidence|No evidence linked|EVIDENCE COVERAGE/);
    expect(asked("evidenceLayer.list")).toEqual([]);
    expect(asked("evidenceLayer.coverage")).toEqual([]);
  });
});
