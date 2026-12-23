import { describe, expect, it } from "vitest";
import { find_state_in_text } from "../shared/state-in-text";
import { build_deterministic_intake_turn } from "./intake-conversation-state";
import { match_story_to_find_help } from "./story-find-help";

const TENANT_STORY = "I rent apartment 12 at 4100 Sample Street in Tacoma, Washington. My hours at work were cut in October and I fell behind. On December 15 the manager taped a notice to my door that says I have 14 days to pay $3,350 or move out. The heat has also been out and I told my landlord twice.";

describe("a typed story leads to Find Help", () => {
  it.each([
    [TENANT_STORY, "housing_violation", "WA"],
    ["My boss in Ohio never paid me for my last two weeks and overtime.", "wage_theft", "OH"],
    ["They fired me after I told my supervisor I'm pregnant. I work in Miami, FL.", "employment_discrimination", "FL"],
    ["Texas stopped my food stamps and I don't know why.", "benefits_denial", "TX"],
    ["My health insurance denied my surgery. I live in Salem, Oregon.", "insurance_denial", "OR"],
    ["Mom has bedsores at her nursing home in Akron, OH and nobody helps.", "elder_abuse", "OH"],
  ])("%s", (story, problem, state_code) => {
    expect(match_story_to_find_help([story])).toEqual({ problem, state_code, partner_danger: false });
  });

  it.each([
    "My car insurance claim was denied after the accident.",
    "The bank is foreclosing on my house in Nevada.",
    "How do I apply for food stamps?",
    "My employer changed my schedule.",
    "I'm behind on my car lease and they want to repossess it.",
    "My ex won't let me see my kids.",
    "Hello",
  ])("asks instead of guessing: %s", story => {
    expect(match_story_to_find_help([story]).problem).toBeNull();
  });

  it("asks when unpaid wages and unfair treatment are both in the story", () => {
    expect(match_story_to_find_help(["My employer didn't pay me and my supervisor harassed me at work."]).problem).toBeNull();
  });

  it("does not ask again when an equally close topic has no steps here", () => {
    expect(match_story_to_find_help(["My roof leaks and there is mold in my apartment"]).problem).toBe("housing_violation");
  });

  it("keeps the problem a person picked before typing", () => {
    expect(match_story_to_find_help(["It started in May."], "snap_denial").problem).toBe("benefits_denial");
    expect(match_story_to_find_help(["It started in May."], "other").problem).toBeNull();
  });

  it.each([
    "My boyfriend keeps hitting me",
    "My boyfriend threatened to kill me. I live in Ohio.",
    "My ex, who drinks, tried to choke me",
    "I'm scared of my husband",
  ])("notices a partner hurting or threatening them: %s", story => {
    expect(match_story_to_find_help([story]).partner_danger).toBe(true);
  });

  it("doesn't mistake other trouble for a partner hurting them", () => {
    expect(match_story_to_find_help(["My ex won't let me see my kids"]).partner_danger).toBe(false);
    expect(match_story_to_find_help(["My husband was hurt at work"]).partner_danger).toBe(false);
  });

  it("leaves the conversation's own turns as they were", () => {
    expect(build_deterministic_intake_turn("other", [TENANT_STORY]).plan).toBeNull();
  });
});

describe("the state in a story", () => {
  it.each([
    [["WA"], "WA"],
    [["Charleston, West Virginia"], "WV"],
    [["Washington, D.C."], "DC"],
    [["I'm in Indiana, Pennsylvania"], "PA"],
    [["I live in California, MD."], "MD"],
    [["Spokane WA 99201"], "WA"],
    [["Kansas City, Missouri"], "MO"],
    [["The house on Washington Street in Salem"], null],
    [["I moved from Texas to Ohio"], null],
    [["Pay me, or I leave. Help me, ok"], null],
    [["tacoma, wa landlord won't fix the heat"], "WA"],
    [["OH"], "OH"],
    [["Hi", "My landlord in Washington will not fix the heat", "OK", "Oh.", "me"], "WA"],
    [["My landlord will not fix the heat", "ok"], null],
    [["Tacoma"], null],
  ])("%j is %s", (statements, code) => expect(find_state_in_text(statements)).toBe(code));
});
