import { beforeEach, describe, expect, it, vi } from "vitest";

const pool_query = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ createDocument: vi.fn(async () => 91), logAudit: vi.fn() }));
vi.mock("./db-legacy", () => ({ getPool: () => ({ query: pool_query }) }));
vi.mock("./storage", () => ({ storagePut: vi.fn(async () => ({ key: "key", url: "url" })), storageDelete: vi.fn() }));

import { find_help_for_case } from "./case-foothold";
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

describe("the state the person picked", () => {
  beforeEach(() => pool_query.mockReset());

  it("is saved with the case, and stays when they add more later", async () => {
    pool_query
      .mockResolvedValueOnce({ rows: [{ intake_session_id: "session" }] })
      .mockResolvedValueOnce({ rows: [{ stabilization: { state_code: "OR" } }] })
      .mockResolvedValue({ rows: [{ intake_session_id: "session" }] });
    await register_declared_intake_context({ case_id: 42, user_id: 7, submission: { ...base, state_code: "OR" } });
    expect(JSON.parse(pool_query.mock.calls[0][1][5])).toEqual({ state_code: "OR" });
    await register_declared_intake_context({
      case_id: 42, user_id: 7,
      submission: { ...base, origin_context: { case_id: 42, originating_route: "/guide/42", originating_surface: "documents", user_intent: "new_evidence" } },
    });
    expect(JSON.parse(pool_query.mock.calls[2][1][5])).toMatchObject({ state_code: "OR" });
  });

  it("must be a real place", async () => {
    await expect(register_declared_intake_context({ case_id: 42, user_id: 7, submission: { ...base, state_code: "ZZ" } }))
      .rejects.toThrow("Use a state or territory code");
  });

  it("wins over a place named in the story, but not over the place of a reviewed eviction", () => {
    const story = "My landlord gave me a 14-day notice to pay rent or move out. I live in Tacoma, Washington.";
    expect(find_help_for_case([], story, "OR").find_help_path).toBe("/find-help?problem=housing_violation&state=OR");
    expect(find_help_for_case([{ claim_type_id: "eviction_unlawful", jurisdiction: "WA" }], story, "OR").find_help_path)
      .toBe("/find-help?problem=housing_violation&state=WA");
  });
});

describe("the way from a case to Find Help", () => {
  const eviction = (jurisdiction: string) => [{ claim_type_id: "eviction_unlawful", jurisdiction }];
  const short_story = "My landlord gave me a 14-day notice to pay rent or move out. I live in Tacoma, Washington.";

  it.each(["WA", "Washington", " washington "])("reads an eviction in %s", jurisdiction => {
    expect(find_help_for_case(eviction(jurisdiction), "")).toEqual({
      find_help_path: "/find-help?problem=housing_violation&state=WA", found_in: "eviction",
    });
  });

  it("uses the person's own story when the review found nothing or hasn't run", () => {
    expect(find_help_for_case([], short_story)).toEqual({
      find_help_path: "/find-help?problem=housing_violation&state=WA", found_in: "story",
    });
    expect(find_help_for_case(eviction("FEDERAL"), short_story).find_help_path).toBe("/find-help?problem=housing_violation&state=WA");
  });

  it("asks when neither says", () => {
    expect(find_help_for_case([], "")).toEqual({ find_help_path: "/find-help", found_in: null });
  });
});
