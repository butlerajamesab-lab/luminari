import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ getPool: () => { throw new Error("no database in unit tests"); } }));

import type { current_rosetta_live_detail } from "../current-law-rosetta-live";
import { plan_contract_traits } from "./contract-assembly";

// Real bill: AK HB 238 as stored in Rosetta and decomposed by ordered-045 (see fixture note).
const fixture = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "ak-hb238-ordered-045.json"), "utf8"));
const text: string = fixture.source_text;

function detail(): current_rosetta_live_detail {
  return {
    contract: "rosetta-rule-live-detail-v1",
    observed_at: null,
    target: { ruleset_version: "rosetta-rule-ref-ordered-045" },
    source: {
      source_content_id: fixture.source_content_id,
      source_document_id: 1,
      source_content_hash: fixture.source_content_hash,
      source_url: null, source_version: null, media_type: null,
      source_text: text,
      document_name: null, document_identifier: null, document_type: null,
    },
    decomposition: { outcome: "decomposed" },
    sections: [],
    units: fixture.units.map((u: any) => ({
      ...u, raw_text: text.slice(u.raw_start, u.raw_end), effective_text: null,
    })),
    markup_events: [],
    hold_receipt: null,
    failure_receipts: [],
  };
}

const FIVE = { layer_contract: "rosetta-layer-contract-v1", handoff_contract: "civic-genome-rosetta-v12-admission-v1", layers: ["H", "W", "A", "O", "D"] };

describe("plan_contract_traits on a real decomposed bill", () => {
  it("uses the exact stored text", () => {
    expect(createHash("sha256").update(text, "utf8").digest("hex")).toBe(fixture.source_content_hash);
  });

  it("writes one scoreless trait per accepted layer of each layered unit, none for structure", () => {
    const plan = plan_contract_traits(detail(), FIVE);
    expect(plan.traits.map(t => t.trait_key)).toEqual([
      "DEFINITIONS:2", "ACCOUNTABILITY:4", "HELP:4", "WORKFLOW:4",
    ]);
    expect(plan.units_without_layer).toBe(2);
    expect(plan.held_units).toEqual([]);
    for (const trait of plan.traits) {
      expect(trait).not.toHaveProperty("confidence");
      expect(trait.signal_status).toBe("confirmed");
      expect(trait.normalized_value.text).toBe(text.slice(Number(trait.normalized_value.raw_start), Number(trait.normalized_value.raw_end)));
    }
  });

  it("is deterministic", () => {
    expect(JSON.stringify(plan_contract_traits(detail(), FIVE))).toBe(JSON.stringify(plan_contract_traits(detail(), FIVE)));
  });

  it("holds, with a reason, a layer the accepted contract does not name", () => {
    const four = { ...FIVE, layers: ["H", "W", "O", "D"] };
    const plan = plan_contract_traits(detail(), four);
    expect(plan.traits.map(t => t.trait_key)).toEqual(["DEFINITIONS:2", "HELP:4", "WORKFLOW:4"]);
    expect(plan.held_units).toEqual([{ unit_ord: 4, layers: ["A", "H", "W"], reason: "layer_outside_accepted_contract:A:rosetta-layer-contract-v1" }]);
  });

  it("refuses a unit whose text is not the exact source slice", () => {
    const bad = detail();
    bad.units[1] = { ...bad.units[1], raw_text: bad.units[1].raw_text + " " };
    expect(() => plan_contract_traits(bad, FIVE)).toThrow("contract_assembly_unit_slice_mismatch");
  });
});
