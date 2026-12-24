import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: new Map<unknown, any[]>(),
  query: vi.fn(),
  insert: vi.fn(),
  references: [] as any[],
}));
vi.mock("./db", () => ({
  // The caller owns the case; who may open one is covered in case-access.test.ts.
  verifyCaseOwnership: vi.fn(),
  verifyCaseWriteAccess: vi.fn(),
  db: {
    select: () => ({ from: (table: unknown) => {
      const query: any = {
        where: () => query,
        then: (resolve: any, reject: any) => Promise.resolve(state.rows.get(table) ?? []).then(resolve, reject),
      };
      return query;
    } }),
    delete: () => ({ where: async () => undefined }),
    insert: () => ({ values: state.insert }),
  },
}));
vi.mock("./db-legacy", () => ({ query_with_diagnostics: state.query }));
vi.mock("./services/current-canonical-state", () => ({ getCurrentCanonicalState: vi.fn() }));
vi.mock("./engine-entrypoint-wrapper", () => ({ withEngineTracking: vi.fn(), ENGINE_IDS: {} }));

import { dualLensRouter } from "./routers/dual-lens";
import { viabilityEngineRouter } from "./routers/viability-engine";
import { claimDetectionResults, elementStrength, evidenceRecords } from "../drizzle/schema";

const authenticated = { user: { id: 1 }, auth: { auth_status: "authenticated" } } as never;

beforeEach(() => {
  state.rows.clear();
  state.insert.mockReset().mockResolvedValue(undefined);
  state.references = [
    { id: 1, claim_type: "Wage theft", jurisdiction: "CO", deadline_type: "filing", source_duration_days: 30 },
    { id: 2, claim_type: "Wage theft", jurisdiction: "WA", deadline_type: "filing", source_duration_days: 1 },
  ];
  state.query.mockReset().mockImplementation(async (_query, _params, options) => ({
    rows: options.label === "resolution_deadlines_references" ? state.references : [],
  }));
});

describe("deadline consumers share the applicability boundary", () => {
  it("Resolve normalizes a legacy request and reads no stored time limit", async () => {
    const caller = dualLensRouter.createCaller(authenticated);
    const result = await caller.get_next_action({ claimType: "wage_theft", jurisdiction: "Colorado" });
    expect(result.deadline_assessment).toMatchObject({ reason: "not_checked", jurisdiction_code: "CO" });
    expect(result).toMatchObject({ has_urgent_deadline: null, nearest_deadline_days: null });
    expect(result.actions[0]).toMatchObject({ urgency: "unknown", type: "deadline", href: "/find-help?problem=wage_theft&state=CO" });
    expect(result.actions.map(action => action.action).join(" ")).not.toMatch(/File within|days to file/);
  });

  it("Where to File and Next Action both say the time limit isn't checked, and neither reads one", async () => {
    const caller = dualLensRouter.createCaller(authenticated);
    const input = { claim_type: "Wage theft", jurisdiction: "CO" };
    const [agency, action] = await Promise.all([caller.find_agency_and_forum(input), caller.get_next_action(input)]);
    expect(agency.deadline_assessment).toEqual(action.deadline_assessment);
    expect(JSON.stringify([agency, action])).not.toContain("source_duration_days");
    expect(state.query.mock.calls.map(([, , options]) => options.label)).not.toContain("resolution_deadlines_references");
    expect(agency.reference_status).toBe("applicability_not_established");
  });

  it("Where to File keeps another state's office out and still offers a national one", async () => {
    state.query.mockImplementation(async (_query, _params, options) => ({
      rows: options.label !== "resolution_agencies_references" ? [] : [
        { id: 10, agency: "CT DOL — Wage Enforcement", domain: "employment", statute: "CT Wage and Salary Act — 2-year SOL, double damages", complaint_pathway: "ctdol.state.ct.us SOL: 2 years — FATAL", added_by: "derived:knowledge-derivation-phase3:ob_connecticut_1" },
      ],
    }));
    const caller = dualLensRouter.createCaller(authenticated);
    const input = { claim_type: "wage_theft", domain: "employment" };
    const washington = await caller.find_agency_and_forum({ ...input, jurisdiction: "WA" });
    expect(washington.agencies).toEqual([]);
    expect(washington.national_offices[0].name).toBe("U.S. Department of Labor, Wage and Hour Division");
    // Connecticut's checked labor office replaces the stored, unchecked one.
    const connecticut = await caller.find_agency_and_forum({ ...input, jurisdiction: "CT" });
    expect(connecticut.checked_offices?.has_deciding_office).toBe(true);
    expect(connecticut.agencies).toEqual([]);
    // Find Help has no checked office for this claim, so the stored one still shows.
    const fired = await caller.find_agency_and_forum({ claim_type: "wrongful_termination", domain: "employment", jurisdiction: "CT" });
    expect(fired.checked_offices).toBeNull();
    expect(fired.agencies.map(agency => agency.name)).toEqual(["CT DOL — Wage Enforcement"]);
  });

  it("Where to File names no court and no fee, for any state or for federal", async () => {
    state.query.mockImplementation(async (_query, _params, options) => ({
      rows: options.label !== "resolution_courts_references" ? [] : [
        { id: 1, court_name: "U.S. District Court, Western District of Washington", jurisdiction: "federal", filing_fee: "405" },
        { id: 6, court_name: "King County Superior Court", jurisdiction: "WA", filing_fee: "200" },
      ],
    }));
    const caller = dualLensRouter.createCaller(authenticated);
    for (const jurisdiction of ["WA", "Washington", "federal", "CA"]) {
      for (const [claim_type, domain] of [["ben_003_social_security_disability_ssdi_ssi_denial", "Benefits"], ["eviction_unlawful", "housing"]]) {
        const answer = JSON.stringify(await caller.find_agency_and_forum({ claim_type, domain, jurisdiction }));
        expect(answer).not.toMatch(/Superior Court|District Court|filing_fee/);
      }
    }
  });

  it("missing jurisdiction remains unresolved rather than matching every workflow", async () => {
    const result = await dualLensRouter.createCaller(authenticated).get_next_action({ claim_type: "Wage theft" });
    expect(result.deadline_assessment.jurisdiction_code).toBeNull();
    expect(result.workflow_available).toBe(false);
    expect(result.nearest_deadline_days).toBeNull();
  });

  it("T3 does not infer a trigger from the old incidentDate parameter", async () => {
    state.rows.set(claimDetectionResults, [{ claimType: "Wage theft", confidenceScore: "1" }]);
    const result = await viabilityEngineRouter.createCaller(authenticated).evaluate_deadlines({
      caseId: 12, incidentDate: 1, jurisdiction: "CO",
    });
    expect(result.results[0]).toMatchObject({ sol_status: "unknown", sol_days_remaining: null });
    expect(result.results[0].deadline_assessment.missing_context).toContain("trigger_event");
    expect(result.results[0].deadline_assessment.missing_context).toContain("event_date");
  });

  it("T7 persists unknown SOL and cannot reduce the evidence score for an unbound catalog deadline", async () => {
    state.rows.set(claimDetectionResults, [{ claimType: "Wage theft", confidenceScore: "1" }]);
    state.rows.set(elementStrength, [{ claimType: "Wage theft", strengthScore: "1", element: "Example element" }]);
    state.rows.set(evidenceRecords, Array.from({ length: 4 }, () => ({ relatedClaim: "Wage theft", reliabilityClass: "primary" })));
    const result = await viabilityEngineRouter.createCaller(authenticated).compute_viability({
      caseId: 12, incidentDate: 1, jurisdiction: "CO",
    });
    expect(result.viability[0]).toMatchObject({ sol_status: "unknown", sol_days_remaining: null, confidence_score: 0.75 });
    expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ caseId: 12, solStatus: "unknown", solDaysRemaining: null }));
    expect(result.viability[0].recommended_action).not.toMatch(/has expired|deadline approaching|Proceed with/);
  });

  it("keeps private viability procedures protected", async () => {
    const caller = viabilityEngineRouter.createCaller({ user: null, auth: { auth_status: "unauthenticated" } } as never);
    await expect(caller.evaluate_deadlines({ case_id: 12 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.compute_viability({ case_id: 12 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(state.query).not.toHaveBeenCalled();
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("propagates catalog read failures instead of reporting no deadlines", async () => {
    state.query.mockRejectedValue(new Error("Catalog unavailable"));
    await expect(dualLensRouter.createCaller(authenticated).get_next_action({
      claim_type: "Wage theft", jurisdiction: "CO",
    })).rejects.toThrow("Catalog unavailable");
  });
});
