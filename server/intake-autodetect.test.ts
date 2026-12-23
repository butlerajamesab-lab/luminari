import { describe, expect, it } from "vitest";
import pipeline_types from "./config/pipeline_types.json";
import { suggestPipelines } from "./map-intake";
import { WORD_LISTS_BY_PIPELINE, autoDetect, buildSignalProfiles } from "./intake-autodetect";

const pipeline_ids = Object.values(pipeline_types.categories).flatMap(category => category.pipelines.map(pipeline => pipeline.id));
const topics = (statement: string) => autoDetect({ what_happened: statement }).suggestions.map(suggestion => suggestion.pipeline_id);

describe("intake problem finder", () => {
  it.each([
    ["My landlord will not fix the heat and gave me an eviction notice", "housing"],
    ["I got a court summons for eviction", "housing"],
    ["My employer did not pay me overtime", "workplace"],
    ["I was fired because I am pregnant", "workplace"],
    ["They cut off my SNAP benefits", "snap"],
    ["My unemployment claim was denied", "unemployment"],
    ["My insurance denied my surgery", "insurance"],
    ["The hospital sent me a huge surprise bill", "medical"],
    ["My mom's nursing home is neglecting her", "nursing"],
    ["My mother is being abused by her caregiver", "elderabuse"],
    ["Social Security says I am not disabled", "disability"],
    ["I am a veteran and the VA denied my claim", "veterans"],
    ["My ex won't let me see my kids", "custody"],
    ["A debt collector keeps calling me", "debtcollection"],
    ["My husband hits me and I am scared", "vulnerable"],
    ["They want to build a pipeline across our tribal land", "triballand"],
  ])("%s", (statement, pipeline_id) => {
    expect(topics(statement)[0]).toBe(pipeline_id);
  });

  it("doesn't offer tribal land to a tenant because landlord contains land", () => {
    expect(topics("My landlord will not fix the heat")).not.toContain("triballand");
  });

  it("ties every topic but education to existing word lists", () => {
    const profiles = buildSignalProfiles();
    for (const [pipeline_id, list_names] of Object.entries(WORD_LISTS_BY_PIPELINE)) {
      expect(pipeline_ids).toContain(pipeline_id);
      for (const list_name of list_names) expect(profiles.has(`${pipeline_id}:${list_name}`)).toBe(true);
    }
    expect(pipeline_ids.filter(pipeline_id => !Object.hasOwn(WORD_LISTS_BY_PIPELINE, pipeline_id))).toEqual(["education"]);
  });

  it("gives the map intake its four starting topics", () => {
    expect(suggestPipelines([], [], null).map(suggestion => suggestion.pipeline_id).sort()).toEqual(["benefits", "housing", "insurance", "workplace"]);
  });

  it.each(["housing", "tenant_rights"])("adds a nearby %s signal to the map's housing topic", pipeline => {
    const housing = suggestPipelines([], [{ pipeline, count: 4 } as never], null).filter(suggestion => suggestion.pipeline_id === "housing");
    expect(housing).toMatchObject([{ confidence: 0.5, source: "signal" }]);
  });
});
