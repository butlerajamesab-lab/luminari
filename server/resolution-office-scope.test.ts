import { describe, expect, it } from "vitest";
import { find_checked_step_list } from "./find-help";
import { ALL_PLACES } from "../shared/jurisdiction-substrate";
import {
  checked_offices, claim_find_help_path, claim_problem, handles_line, national_offices, office_state, offices_for_state,
  type stored_agency,
} from "./resolution-office-scope";

/** Rows as they are stored in agency_authority_map, read December 24, 2026. */
const from = (list: string) => `derived:knowledge-derivation-phase3:ob_${list}`;
const rows: stored_agency[] = [
  { id: 1, agency: "DOL Wage and Hour Division — Birmingham (Primary)", domain: "employment", statute: "FLSA — primary wage enforcement", complaint_pathway: "dol.gov/whd SOL: 2 years (3 if willful) — FATAL", added_by: from("alabama_0") },
  { id: 2, agency: "Alabama DHR Fair Hearings", domain: "healthcare", statute: "SNAP, Medicaid, TANF fair hearings", complaint_pathway: "dhr.alabama.gov — file within 30 days SOL: 30 days — FATAL", added_by: from("alabama_1") },
  { id: 3, agency: "Alabama ADOL — UI Appeals", domain: "unemployment", statute: "UI denial — 12-day appeal deadline", complaint_pathway: "labor.alabama.gov — appeal to Board SOL: 12 days — FATAL", added_by: from("alabama_2") },
  { id: 10, agency: "CT DOL — Wage Enforcement", domain: "employment", statute: "CT Wage and Salary Act — 2-year SOL, double damages", complaint_pathway: "ctdol.state.ct.us SOL: 2 years — FATAL", added_by: from("connecticut_1") },
  { id: 13, agency: "Mashantucket Pequot Tribal Nation — Social Services", domain: "healthcare", statute: null, complaint_pathway: null, added_by: from("connecticut_4") },
  { id: 35, agency: "WHD Manchester (Primary Wage)", domain: "employment", statute: "FLSA + NH wage enforcement", complaint_pathway: "dol.gov/whd SOL: 2 yrs FLSA / 3 yrs NH — FATAL", added_by: from("new_hampshire_0") },
  { id: 39, agency: "NC Human Relations Commission (NCHRC)", domain: "employment", statute: "Housing and employment discrimination under NC law — limited LGBTQ+ protection", complaint_pathway: "ncdhhs.gov — file within 180 days; workshares with EEOC/HUD; limited enforcement capacity SOL: 180 days — FATAL", added_by: from("north_carolina_0") },
  { id: 52, agency: "EEOC — Charlotte District Office (covers SC — Federal Hook)", domain: "employment", statute: "Federal employment discrimination — LGBTQ+ EEOC only; 300-day deadline", complaint_pathway: "eeoc.gov — primary enforcement in SC; workshares with SCHAC SOL: 300 days — FATAL", added_by: from("south_carolina_0") },
];
const ids = (state: string | null, subject: string) => offices_for_state(rows, state, subject).map(row => row.id);

describe("offices for one state", () => {
  it("reads the state from the list a row came from", () => {
    expect(rows.map(row => office_state(row.added_by))).toEqual(["AL", "AL", "AL", "CT", "CT", "NH", "NC", "SC"]);
    expect(office_state("manual")).toBeNull();
    expect(office_state(null)).toBeNull();
  });

  it("never shows one state's office to another", () => {
    expect(ids("WA", "employment")).toEqual([]);
    expect(ids("AL", "employment")).toEqual([1]);
    expect(ids("CT", "Employment")).toEqual([10]);
    expect(ids("SC", "employment")).toEqual([52]);
  });

  it("shows none without a state, or for an office whose state isn't known", () => {
    expect(ids(null, "employment")).toEqual([]);
    expect(ids("federal", "employment")).toEqual([]);
    expect(offices_for_state([{ ...rows[0], added_by: "manual" }], "AL", "employment")).toEqual([]);
  });

  it("matches whole words, and finds benefits offices by the benefit they handle", () => {
    expect(ids("AL", "Benefits")).toEqual([2, 3]);
    expect(ids("NC", "Housing")).toEqual([39]);
  });

  it("holds a Native Nation's own offices", () => {
    expect(ids("CT", "Healthcare")).toEqual([]);
  });

  it("carries no stored time limit, in any field, for any state", () => {
    for (const state of ["AL", "CT", "NH", "NC", "SC"]) {
      const shown = JSON.stringify(offices_for_state(rows, state, "employment housing benefits healthcare"));
      expect(shown).not.toMatch(/SOL|FATAL|deadline|\d+[ -]?(?:day|yr|year|month)/i);
    }
    expect(handles_line("CT Wage and Salary Act — 2-year SOL, double damages")).toBe("CT Wage and Salary Act");
    expect(handles_line("UI denial — 12-day appeal deadline")).toBe("UI denial");
    expect(handles_line("30-day appeal")).toBeNull();
    expect(handles_line(null)).toBeNull();
  });

  it("drops our own notes from the name and opens only the office's site", () => {
    expect(offices_for_state(rows, "SC", "employment")[0]).toEqual({
      id: 52, name: "EEOC — Charlotte District Office", handles: "Federal employment discrimination", site: "https://eeoc.gov",
    });
    expect(offices_for_state(rows, "AL", "employment")[0].site).toBe("https://dol.gov/whd");
  });
});

describe("offices Find Help has checked", () => {
  const names = (claim: string, domain: string, state = "WA") =>
    checked_offices(claim, domain, state)?.offices.map(office => office.name);

  it("gives Washington's own office for each kind of claim", () => {
    expect(names("wage_theft", "employment")).toEqual(["Washington Department of Labor and Industries"]);
    expect(names("discrimination_employment", "employment")).toContain("Washington State Human Rights Commission");
    expect(names("eviction_unlawful", "housing")?.[0]).toBe("Eviction Defense Screening Line, Northwest Justice Project");
  });

  it("sends a benefits claim only to the office that handles that benefit", () => {
    const legal_aid = "CLEAR legal aid line (outside King County)";
    expect(names("ben_001_medicaid_denial_wrongful_termination_or_reduction", "Benefits")).toEqual(["Health Care Authority", legal_aid]);
    expect(names("ben_002_snap_food_stamps_wrongful_denial_or_termination", "Benefits")).toEqual(["Washington SNAP information", legal_aid]);
    expect(names("ben_003_social_security_disability_ssdi_ssi_denial", "Benefits")).toEqual(["Social Security Administration", legal_aid]);
  });

  it("keeps the eviction line for eviction, not for discrimination", () => {
    expect(names("hou_001_housing_discrimination_race_national_origin_fha", "Housing")).not.toContain("Eviction Defense Screening Line, Northwest Justice Project");
    expect(names("hou_001_housing_discrimination_race_national_origin_fha", "Housing")).toContain("Washington State Human Rights Commission");
  });

  it("keeps the discrimination office for discrimination, not for an ordinary lockout", () => {
    for (const claim of ["hou_005_illegal_eviction_lockout", "eviction_unlawful", "habitability_violation"]) {
      const answer = checked_offices(claim, "housing", "WA");
      expect(answer?.offices.map(office => office.name), claim).not.toContain("Washington State Human Rights Commission");
      expect(answer?.has_deciding_office, claim).toBe(false);
    }
  });

  it("reads a source number as the claim it names", () => {
    for (const [number, claim] of [
      ["BEN-003", "ben_003_social_security_disability_ssdi_ssi_denial"],
      ["HOU-005", "hou_005_illegal_eviction_lockout"],
      ["EMP-005", "emp_005_wage_theft_minimum_wage_violation"],
    ]) {
      for (const domain of ["Benefits", "Housing", "Employment"]) {
        expect(checked_offices(number, domain, "WA")).toEqual(checked_offices(claim, domain, "WA"));
      }
    }
  });

  it("matches what Find Help shows, in every place", () => {
    for (const { code } of ALL_PLACES) {
      const list = find_checked_step_list("wage_theft", code);
      const shown = checked_offices("wage_theft", "employment", code)?.offices ?? [];
      expect(shown, code).toEqual(list.status === "checked" ? list.list.confirmed.offices : []);
    }
  });

  it("gives none without a state, or for a claim Find Help has no problem for", () => {
    expect(checked_offices("wage_theft", "employment", null)).toBeNull();
    expect(checked_offices("wage_theft", "employment", "federal")).toBeNull();
    expect(checked_offices("wrongful_termination", "employment", "WA")).toBeNull();
  });
});

describe("national help", () => {
  it("matches a claim to its Find Help problem, and to none when it isn't sure", () => {
    expect(claim_problem("wage_theft", "employment")).toBe("wage_theft");
    expect(claim_problem("emp_001_race_color_discrimination_disparate_treatment", "Employment")).toBe("employment_discrimination");
    expect(claim_problem("hou_005_illegal_eviction_lockout", "Housing")).toBe("housing_violation");
    expect(claim_problem("ben_002_snap_food_stamps_wrongful_denial_or_termination", "Benefits")).toBe("benefits_denial");
    expect(claim_problem("wrongful_termination", "employment")).toBeNull();
    expect(claim_problem("constructor", "constructor")).toBeNull();
  });

  it("always offers someone to call, once each", () => {
    for (const problem of ["wage_theft", "housing_violation", "benefits_denial", null] as const) {
      const names = national_offices(problem).map(contact => contact.name);
      expect(names).toContain("211, local help of any kind");
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("opens Find Help on the problem and state it knows", () => {
    expect(claim_find_help_path("wage_theft", "WA")).toBe("/find-help?problem=wage_theft&state=WA");
    expect(claim_find_help_path(null, "federal")).toBe("/find-help");
  });
});
