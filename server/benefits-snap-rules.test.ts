import { describe, expect, it } from "vitest";
import { BENEFIT_PROGRAMS } from "./benefits-navigator";
import { STATE_FOOD_HELP_LIMITS } from "./benefits-snap-rules";
import { getStateBenefits, getStatesWithOverlays, type StateCode } from "./benefits-state-overlays";

const food_help = (code: StateCode) => {
  const program = getStateBenefits(BENEFIT_PROGRAMS, code).find(item => item.id === "snap");
  if (!program) throw new Error(code);
  return program;
};

describe("food help rules by state", () => {
  it("gives Washington and Oregon their own income limit, not the federal one", () => {
    for (const [code, name] of [["WA", "Washington"], ["OR", "Oregon"]] as const) {
      const program = food_help(code);
      expect(program.who_qualifies).toContain(`${name}'s rule: income before deductions up to 200%`);
      expect(program.who_qualifies).toContain("$2,660 a month for one person");
      expect(program.who_qualifies).toContain("Savings and property usually don't count.");
      expect(program.income_threshold).not.toContain("130%");
      expect(program.max_benefit).toContain("$306 a month for one person, $562 for two");
    }
    expect(food_help("OR").phone).toBe("1-800-699-9075");
  });

  it("gives Arkansas both of its limits", () => {
    const program = food_help("AR");
    expect(program.who_qualifies).toMatch(/165% .* 60 or older or has a disability, or 130% for other homes/);
    expect(program.income_threshold).toMatch(/165% .*130%/);
    expect(program.who_qualifies).toMatch(/\$5,500 for 12 months in a row, once every five years/);
  });

  it("labels the 130% rule as federal when no state is chosen", () => {
    const program = BENEFIT_PROGRAMS.find(item => item.id === "snap");
    expect(program?.who_qualifies).toMatch(/^Federal rule: .*130%.*Many states allow more/);
    expect(program?.max_benefit).toContain("$306");
  });

  it("says whose rule it is, with a dated source, in every state and territory", () => {
    const codes = getStatesWithOverlays();
    expect(codes).toHaveLength(56);
    // USDA's November 2026 page lists 44 places with their own limits. New York has two, so it is handled apart.
    expect(Object.keys(STATE_FOOD_HELP_LIMITS)).toHaveLength(43);
    const federal = codes.filter(code => food_help(code).who_qualifies.includes("uses the federal rule"));
    expect(federal.sort()).toEqual(["ID", "IN", "KS", "MO", "MS", "SD", "TN", "UT", "WY"]);
    for (const code of codes) {
      const program = food_help(code);
      expect(program.who_qualifies, code).toMatch(/'s rule: |uses the federal rule|runs its own food program/);
      expect(program.rule_sources?.length, code).toBeGreaterThan(0);
      for (const source of program.rule_sources ?? []) expect(source.read_on, code).toMatch(/^2026-\d{2}-\d{2}$/);
    }
  });

  it("doesn't show SNAP amounts where the territory runs its own program", () => {
    for (const code of ["PR", "AS", "MP"] as const) {
      expect(food_help(code)).toMatchObject({ income_threshold: undefined, max_benefit: undefined });
    }
    expect(food_help("AK").max_benefit).toContain("$392");
    expect(food_help("HI").max_benefit).toContain("$496");
  });
});
