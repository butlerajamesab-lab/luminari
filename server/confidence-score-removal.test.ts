import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// These pure functions never touch the database; the stub only keeps the import side-effect free.
const execute = vi.fn();
vi.mock("./db", () => ({ db: { execute: (...args: unknown[]) => execute(...args) } }));

import { compare_evidence_to_rule } from "./evidence-confidence-engine-service";
import { measure_remedy_fit } from "./remedy-feasibility-engine-service";
import { assign_signal_review, getEscalationSummary, HUMAN_REVIEW_TIER } from "./signal-governance";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

// Copied from the live Lighthouse tables on 2026-12-21 (stored as JSON text).
const benefits_delay_rule = {
  required_evidence: '["benefit_letter"]',
  supporting_evidence: '["email_communication", "witness_statement"]',
  alternative_evidence: "[]",
};
const administrative_hearing_rule = {
  strategy_type: "administrative_hearing",
  estimated_cost: 0,
  filing_fee: 0,
  time_requirement_days: 98,
  attorney_required: false,
  prerequisites:
    '["Exhaust internal agency appeal or grievance process", "File hearing request within statutory deadline (often 30–90 days)", "Evidence required: benefit_letter, eviction_notice, witness_statement"]',
  alternative_path: "civil_court",
};

describe("evidence checklist replaces the evidence confidence score", () => {
  it("lists what the stored rule requires, what is present and what is missing", () => {
    const result = compare_evidence_to_rule("benefits_delay", benefits_delay_rule, [
      { type: "email_communication", source: "first_party", corroborated: false },
    ]);
    expect(result).toEqual({
      claim_type: "benefits_delay",
      rule_found: true,
      required_present: [],
      required_missing: ["benefit_letter"],
      supporting_present: ["email_communication"],
      supporting_missing: ["witness_statement"],
      alternatives_present: [],
      contradicted_items: [],
      uncorroborated_first_party_items: ["email_communication"],
    });
    expect(Object.keys(result).some((key) => /score|confidence|level/i.test(key))).toBe(false);
  });

  it("says plainly when no rule exists instead of guessing", () => {
    const result = compare_evidence_to_rule("not_a_claim", null, [{ type: "benefit_letter" }]);
    expect(result.rule_found).toBe(false);
    expect(result.required_missing).toEqual([]);
  });

  it("flags contradicted items by name", () => {
    const result = compare_evidence_to_rule("benefits_delay", benefits_delay_rule, [
      { type: "benefit_letter", source: "government", has_contradictions: true },
    ]);
    expect(result.required_present).toEqual(["benefit_letter"]);
    expect(result.contradicted_items).toEqual(["benefit_letter"]);
  });
});

describe("remedy fit replaces the feasibility score", () => {
  it("compares stored cost, time, attorney need and prerequisites with what the person has", () => {
    const fit = measure_remedy_fit(administrative_hearing_rule, {
      budget: 0,
      timeAvailableDays: 60,
      hasAttorney: false,
      prerequisitesMet: ["Exhaust internal agency appeal or grievance process"],
    });
    expect(fit).toEqual({
      cost_needed: 0,
      budget_covers_cost: true,
      time_needed_days: 98,
      time_available_covers_need: false,
      attorney_required: false,
      has_attorney: false,
      prerequisites_met: ["Exhaust internal agency appeal or grievance process"],
    });
  });
});

describe("signals go to human review with measured facts, not a score", () => {
  it("assigns every signal to the human review tier and carries the inputs as facts", () => {
    const review = assign_signal_review({
      signalType: "frequency_spike",
      datasetId: "osha_inspections",
      title: "Inspection count spike",
      severityLevel: "medium",
      sampleSize: 100000,
      recordCount: 2595,
      temporalSpan: 365,
      geographicScope: "state",
      hasCorroboration: false,
      gateLogId: 1,
    });
    expect(review.tier).toBe(HUMAN_REVIEW_TIER);
    expect(review.tier.autoEscalate).toBe(false);
    expect(review.measured_facts).toEqual({
      records_analyzed: 100000,
      pattern_count: 2595,
      days_covered: 365,
      geographic_scope: "state",
      corroboration_recorded: false,
    });
  });

  it("keeps missing inputs as not recorded rather than zero", () => {
    const review = assign_signal_review({
      signalType: "frequency_spike",
      datasetId: "osha_inspections",
      title: "t",
      severityLevel: "low",
      gateLogId: 2,
    });
    expect(review.measured_facts.records_analyzed).toBeNull();
    expect(review.measured_facts.corroboration_recorded).toBeNull();
  });

  it("counts every stored review status, keeping older tier names and human review", async () => {
    execute.mockResolvedValueOnce({
      rows: [
        { escalation_status: "tier_2_review", cnt: "3" },
        { escalation_status: "human_review", cnt: "2" },
      ],
    });
    const summary = await getEscalationSummary();
    expect(summary.map((row) => [row.tierName, row.signalCount, row.autoEscalate])).toEqual([
      ["human_review", 2, false],
      ["tier_2_review", 3, false],
    ]);
  });

  it("shows human review with zero when no status is stored yet (live state on 2026-12-21)", async () => {
    execute.mockResolvedValueOnce({ rows: [] });
    const summary = await getEscalationSummary();
    expect(summary).toEqual([
      { tierName: "human_review", action: HUMAN_REVIEW_TIER.action, signalCount: 0, autoEscalate: false },
    ]);
  });

  it("stores no confidence score for new signals", () => {
    const source = read("server/signal-governance.ts");
    expect(source).not.toContain("calculateSignalConfidence");
    expect(source).toContain("${null}");
  });
});

describe("pages show no confidence numbers", () => {
  const pages = [
    "client/src/pages/MissionControl.tsx",
    "client/src/pages/WorkbenchDashboard.tsx",
    "client/src/pages/GuidedIntake.tsx",
    "client/src/pages/EntityDedup.tsx",
    "client/src/pages/SignalRegistry.tsx",
    "client/src/pages/SovereignControl.tsx",
    "client/src/components/lighthouse/GateReviewPanel.tsx",
    "client/src/components/lighthouse/StrategyProjectionPanel.tsx",
  ];
  it.each(pages)("%s renders no confidence percentage or Avg Impact", (path) => {
    const source = read(path);
    expect(source).not.toMatch(/[Cc]onfidence[A-Za-z_]*\s*\*\s*100/);
    expect(source).not.toMatch(/\*\s*100\)?[^\n]{0,30}% ?conf/);
    expect(source).not.toContain("Avg Impact");
    expect(source).not.toContain("Avg Confidence");
  });
});
