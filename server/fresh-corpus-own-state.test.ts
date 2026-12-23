import { describe, expect, it } from "vitest";
import { record_state_code, xlsxCandidate } from "./services/fresh-corpus-reconciliation-v1";

// Values below are cells from the v3_13 registry workbook, trimmed.
function stateOf(sheet: string, values: Record<string, string>, jurisdiction_hint: string | null = null) {
  const result = xlsxCandidate({
    runId: "11111111-1111-4111-8111-111111111111",
    artifact: { artifact_key: "registry.xlsx", object_name: "registry.xlsx", jurisdiction_hint },
    contentSha256: "a".repeat(64),
    text: "",
  } as any, {
    sheet, row: 2, headers: Object.keys(values), values,
    cells: {}, source_values: [], row_role: "data", header_state: "typed_header",
  } as any);
  return { state_code: result.state_code, jurisdiction_resolution_state: result.jurisdiction_resolution_state };
}

describe("a workbook row's own state", () => {
  it("wins over another state named earlier in the text", () => {
    expect(stateOf("pass3_policy_alert", {
      jurisdiction_name: "Massachusetts",
      title: "UI \u2014 10-DAY APPEAL DEADLINE: TIED SHORTEST IN REGISTRY",
      body: "BUT the appeal deadline is only 10 DAYS from mailing \u2014 tied with Georgia for the shortest.",
    }).state_code).toBe("MA");
    expect(stateOf("signal_master", {
      jurisdiction_code: "MO",
      title: "MO Wage Claim SOL: 2 years (FLSA is 2-3 yrs)",
      body: "Missouri does not have a state equivalent of New York's 6-year NYLL or California's 3-year DLSE SOL.",
    }).state_code).toBe("MO");
  });

  it("wins over a street name, a shorter state name and an office address", () => {
    expect(stateOf("program_master", {
      jurisdiction_code: "MA", program_name: "Massachusetts SNAP / Food Assistance",
      address: "600 Washington St, Boston MA 02111 (DTA main)",
    }).state_code).toBe("MA");
    expect(stateOf("verified_enforcement_agency", {
      state: "WV", jurisdiction: "state", agency_name: "West Virginia Human Rights Commission",
    }).state_code).toBe("WV");
    expect(stateOf("federal_legislator", {
      state: "Washington", jurisdiction: "federal", full_entity_name: "Pramila Jayapal",
      physical_address: "2346 RHOB, Rayburn House Office Building, Washington, DC 20515",
    }).state_code).toBe("WA");
  });

  it("reads the workbook's spellings of DC and the U.S. Virgin Islands", () => {
    expect(record_state_code({ jurisdiction_name: "Washington Dc" })).toBe("DC");
    expect(record_state_code({ jurisdiction_name: "US Virgin Islands" })).toBe("VI");
  });

  it("falls back to the text when the column holds something else or the columns disagree", () => {
    for (const value of ["$875/week \u2014 HIGHEST IN REGISTRY", "MULTI (Federal + State)", "ALL", "federal", ""]) {
      expect(record_state_code({ state: value })).toBeNull();
    }
    expect(record_state_code({ state: "GA", jurisdiction_name: "New Jersey" })).toBeNull();
    expect(stateOf("pass3_policy_alert", { state: "ALL", body: "File with the Ohio agency." }).state_code).toBe("OH");
  });

  it("still reports a conflict when the source file is known to be for another state", () => {
    expect(stateOf("pass3_policy_alert", { jurisdiction_name: "New Jersey", body: "Appeal" }, "GA"))
      .toEqual({ state_code: null, jurisdiction_resolution_state: "conflict" });
  });
});
