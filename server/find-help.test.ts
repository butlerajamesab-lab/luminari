import { describe, expect, it, vi } from "vitest";
import { FIND_HELP_BY_SITUATION, FIND_HELP_PROBLEMS, category_find_help_path, find_help_path } from "../shared/find-help";
import type { StepListCheck } from "./config/checked-step-lists";
import { connectSourceWorkflows } from "./engines/intake-spine/source-workflow-registry";
import { computeHash } from "./engines/intake-spine/utils";
import { find_checked_step_list } from "./find-help";

// Shape and text of the stored Washington elder abuse list, steps 1 and 2.
const steps = [
  { step: "1", action_required: "Ensure Immediate Safety\n911 if emergency. Document observations with dates.", deadline: "Immediately", agency___contact: "911 if emergency", documents_needed: "Observations" },
  { step: "2", action_required: "Report to WA APS — 24/7\nWA Adult Protective Services: 866-363-4276 (24/7)", deadline: "Immediately", agency___contact: "WA APS", documents_needed: "Observations" },
];
const row = {
  uuid: "sdw_wa_elder_abuse", workflow_type: "elder_abuse", jurisdiction: "WA", verification_status: "source_attached",
  registry_steps: steps, candidate_group_id: "group", run_id: "run", jurisdiction_code: "WA",
  promoted_workflow_type: "elder_abuse", preferred_steps: steps, preferred_source_steps: steps,
  source_stage_row_ids: [1], source_logical_record_ids: ["logical"], source_files: ["source.docx"],
  record_fingerprint: "fingerprint", disposition: "inserted", bound_source_count: 1,
};
const stored_steps_hash = computeHash(connectSourceWorkflows([row]).workflows[0].steps);
const check: StepListCheck = {
  registry_id: "sdw_wa_elder_abuse",
  stored_steps_hash,
  office: { name: "WA Adult Protective Services", phone: "877-734-6277" },
  deadline: { text: "Report right away.", source_url: "https://www.dshs.wa.gov/" },
  checked_on: "2026-12-17",
  sources: [{ label: "DSHS", url: "https://www.dshs.wa.gov/" }],
  corrected_steps: { 2: { action: "Report to WA Adult Protective Services: 877-734-6277" } },
};
const pool = () => ({ query: vi.fn(async () => ({ rows: [row] })) });

describe("checked step lists", () => {
  it("never reads or returns a stored list that has no check", async () => {
    const database = pool();
    expect(await find_checked_step_list(database, "elder_abuse", "WA", [])).toEqual({ status: "not_checked" });
    expect(database.query).not.toHaveBeenCalled();
  });

  it("shows a checked list with its corrected step", async () => {
    const result = await find_checked_step_list(pool(), "elder_abuse", "WA", [check]);
    expect(result.status).toBe("checked");
    expect(JSON.stringify(result)).toContain("877-734-6277");
    expect(JSON.stringify(result)).not.toContain("866-363-4276");
  });

  it("shows the replacement when the stored list answers the wrong problem", async () => {
    const replacement_steps = [{ step_number: 1, action: "Call 877-734-6277", office: null, deadline: null, documents: null }];
    const result = await find_checked_step_list(pool(), "elder_abuse", "WA", [{ ...check, corrected_steps: undefined, replacement_steps }]);
    expect(result).toMatchObject({ status: "checked", list: { steps: replacement_steps } });
  });

  it("withholds the list when its stored steps changed, or for another state or problem", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await find_checked_step_list(pool(), "elder_abuse", "WA", [{ ...check, stored_steps_hash: "old" }])).toEqual({ status: "not_checked" });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(await find_checked_step_list(pool(), "elder_abuse", "OR", [check])).toEqual({ status: "not_checked" });
    expect(await find_checked_step_list(pool(), "wage_theft", "WA", [check])).toEqual({ status: "not_checked" });
  });
});

describe("find help links", () => {
  it("sends each matching help link to its own problem and leaves the rest alone", () => {
    expect(Object.keys(FIND_HELP_BY_SITUATION)).toHaveLength(12);
    expect(find_help_path("snap_denial")).toBe("/find-help?problem=benefits_denial&situation=snap_denial");
    expect(find_help_path("zoning_dispute")).toBeNull();
    expect(category_find_help_path("housing")).toBe("/find-help?problem=housing_violation");
    expect(category_find_help_path("insurance")).toBe("/find-help");
    expect(category_find_help_path("tribal")).toBe("/find-help");
  });

  it("gives every problem a contact a person can use, with a source", () => {
    for (const problem of FIND_HELP_PROBLEMS) {
      expect(problem.contacts.length).toBeGreaterThan(0);
      for (const contact of problem.contacts) {
        expect(contact.phone ?? contact.link).toBeTruthy();
        expect(contact.source.url).toMatch(/^https:\/\//);
      }
    }
  });
});
