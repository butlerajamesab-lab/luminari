import { describe, expect, it } from "vitest";
import { autoDetect } from "./intake-autodetect";
import { build_deterministic_intake_turn } from "./intake-conversation-state";

describe("deterministic intake conversation", () => {
  it("always offers the general intake after enough unmatched context", () => {
    const result = build_deterministic_intake_turn("other", [
      "Something happened that does not fit the menu.",
      "A few people and an organization were involved.",
      "I have a note but I am still figuring it out.",
    ]);

    expect(result.stage).toBe("plan_ready");
    expect(result.plan).toMatchObject({
      pipelineType: "other",
      selectionBasis: "general_fallback",
      caseName: "General Investigation",
      ready: true,
    });
    expect(result.reply).toContain("do not need to force this into a category");
  });

  it.each([
    "My landlord gave me a notice to pay rent or move out.",
    "My landlord gave me a 14-day notice to pay rent or vacate.",
    "The landlord says I have 30 days to move out.",
    "I got a notice to move out from my landlord.",
  ])("files a notice from the landlord as housing: %s", first => {
    const result = build_deterministic_intake_turn("other", [first, "I live in Salem, Oregon.", "I have the notice."]);
    expect(result.plan).toMatchObject({ pipelineType: "housing", selectionBasis: "deterministic_rules", ready: true });
  });

  it.each([
    "My boss told me to move out of the way.",
    "My landlord is a friend of mine.",
  ])("does not file it as housing without a notice: %s", first => {
    expect(build_deterministic_intake_turn("other", [first, "It was last week.", "I have a photo."]).plan)
      .toMatchObject({ pipelineType: "other" });
  });

  it("keeps an explicitly selected pipeline instead of letting text reroute it", () => {
    const result = build_deterministic_intake_turn("tenant_rights", [
      "My insurance claim was denied.",
      "The insurer sent a letter.",
      "I have the policy and denial notice.",
    ]);

    expect(result.plan).toMatchObject({
      pipelineType: "tenant_rights",
      selectionBasis: "explicit_pipeline",
    });
  });

  it("returns a general suggestion for every non-empty unmatched intake", () => {
    const result = autoDetect({ combined_text: "quizzical zephyrs orbit mauve lanterns" });

    expect(result.suggestions[0]).toMatchObject({
      pipeline_id: "other",
      category: "general",
      label: "General Investigation",
      confidence: 0,
    });
  });
});
