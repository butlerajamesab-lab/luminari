import { describe, expect, it } from "vitest";
import { FIND_HELP_PROBLEMS, deadlines_in } from "./find-help";
import { ALL_PLACES } from "./jurisdiction-substrate";

const benefits = FIND_HELP_PROBLEMS.find(problem => problem.key === "benefits_denial")!;
const text_in = (state_code: string) => deadlines_in(benefits, state_code).map(deadline => deadline.text).join("\n");

describe("the food stamps time limit", () => {
  it("shows only where SNAP runs", () => {
    const without_snap = ALL_PLACES.filter(place => !text_in(place.code).includes("90 days")).map(place => place.code);
    expect(without_snap).toEqual(["PR", "AS", "MP"]);
  });

  it("gives every place exactly one entry, and the three territories somewhere to ask", () => {
    for (const { code } of [...ALL_PLACES, { code: "" }]) expect(deadlines_in(benefits, code)).toHaveLength(1);
    expect(text_in("PR")).toContain("Ask the office on your notice");
  });
});
