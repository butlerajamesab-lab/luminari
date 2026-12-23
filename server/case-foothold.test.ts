import { beforeEach, describe, expect, it, vi } from "vitest";

const pool_query = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ createDocument: vi.fn(async () => 91), logAudit: vi.fn() }));
vi.mock("./db-legacy", () => ({ getPool: () => ({ query: pool_query }) }));
vi.mock("./storage", () => ({ storagePut: vi.fn(async () => ({ key: "key", url: "url" })), storageDelete: vi.fn() }));

import { eviction_find_help_path } from "./case-foothold";
import { register_declared_intake_context } from "./declared-intake-context";

const base = {
  entry_surface: "conversation_intake" as const,
  selection_basis: "deterministic_rules" as const,
  selected_pipeline: "housing",
  statements: [{ prompt_id: "statement_1", text: "The 14 days run out on December 29." }],
};
const tenant_date = { description: "The date you said you have to act by", date: "2026-12-29" };

describe("the date the person gave", () => {
  beforeEach(() => pool_query.mockReset());

  it("is saved with the case as their date, not an irreversible legal one", async () => {
    pool_query.mockResolvedValue({ rows: [{ intake_session_id: "session" }] });
    await register_declared_intake_context({ case_id: 42, user_id: 7, submission: { ...base, deadlines: [tenant_date] } });
    expect(pool_query).toHaveBeenCalledOnce();
    expect(JSON.parse(pool_query.mock.calls[0][1][5])).toEqual({ deadlines: [{ ...tenant_date, is_irreversible: false }] });
  });

  it("survives when they add more to the case later", async () => {
    const earlier = { urgent_situation: "No heat", deadlines: [{ ...tenant_date, is_irreversible: false }] };
    pool_query
      .mockResolvedValueOnce({ rows: [{ stabilization: earlier }] })
      .mockResolvedValue({ rows: [{ intake_session_id: "session" }] });
    await register_declared_intake_context({
      case_id: 42, user_id: 7,
      submission: { ...base, origin_context: { case_id: 42, originating_route: "/guide/42", originating_surface: "documents", user_intent: "new_evidence" }, deadlines: [tenant_date, { description: "Hearing", date: "2027-01-05" }] },
    });
    expect(JSON.parse(pool_query.mock.calls[1][1][5])).toMatchObject({
      urgent_situation: "No heat",
      deadlines: [{ ...tenant_date, is_irreversible: false }, { description: "Hearing", date: "2027-01-05", is_irreversible: false }],
    });
  });

  it("must be a real day", async () => {
    await expect(register_declared_intake_context({
      case_id: 42, user_id: 7, submission: { ...base, deadlines: [{ description: "Date", date: "2026-02-30" }] },
    })).rejects.toThrow("Use a real date");
  });
});

describe("the way from an eviction to Find Help", () => {
  it.each([["WA"], ["Washington"], [" washington "]])("reads %s", jurisdiction => {
    expect(eviction_find_help_path([{ claim_type_id: "eviction_unlawful", jurisdiction }])).toBe("/find-help?problem=housing_violation&state=WA");
  });
  it("lets the person pick when the place isn't a state, and stays quiet for other cases", () => {
    expect(eviction_find_help_path([{ claim_type_id: "eviction_unlawful", jurisdiction: "FEDERAL" }])).toBe("/find-help?problem=housing_violation");
    expect(eviction_find_help_path([{ claim_type_id: "benefits_denial", jurisdiction: "WA" }])).toBeNull();
  });
});
