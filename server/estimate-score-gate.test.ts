import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import {
  ESTIMATE_SCORE_FIELD_NAMES,
  ESTIMATE_SCORE_ONLY_PATHS,
  can_view_estimate_scores,
  withhold_estimate_scores,
} from "./_core/estimate-score-gate";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";

const base_user = {
  id: 7,
  open_id: null,
  name: "Reader",
  email: "reader@example.org",
  created_at: 0,
  updated_at: 0,
  last_signed_in: 0,
  plan: "internal",
};
const real_admin = { ...base_user, role: "admin", login_method: "supabase" };
const real_reader = { ...base_user, role: "user", login_method: "supabase" };
const public_read_operator = { ...base_user, role: "admin", login_method: "single_operator_public_read" };

const guest_ctx = { user: null, auth: { auth_status: "unauthenticated" } } as never;
const admin_ctx = { user: real_admin, auth: { auth_status: "authenticated_profile_resolved" } } as never;
const reader_ctx = { user: real_reader, auth: { auth_status: "authenticated_profile_resolved" } } as never;

describe("who may see estimate scores", () => {
  it("allows only a real admin sign-in", () => {
    expect(can_view_estimate_scores({ user: real_admin as never })).toBe(true);
    expect(can_view_estimate_scores({ user: real_reader as never })).toBe(false);
    expect(can_view_estimate_scores({ user: null })).toBe(false);
    expect(can_view_estimate_scores({})).toBe(false);
  });

  it("does not count the public-read fallback user as an admin", () => {
    expect(public_read_operator.role).toBe("admin");
    expect(can_view_estimate_scores({ user: public_read_operator as never })).toBe(false);
  });

  it("keeps scores for system callers", () => {
    expect(can_view_estimate_scores({ user: null, isSystem: true })).toBe(true);
  });
});

describe("withholding estimate scores from an answer", () => {
  it("sets every listed field to null at any depth and keeps the rest", () => {
    const answer = {
      matches: [
        { program: "SNAP", relevance_score: 8.5, reasons: ["income"], nested: { matchScore: 71, name: "A" } },
        { program: "WIC", relevance_score: 3, reasons: [] },
      ],
      summary: { avgSuccessScore: 62, total: 2 },
    };
    const out = withhold_estimate_scores("benefits.match", answer) as typeof answer;
    expect(out.matches[0].relevance_score).toBeNull();
    expect(out.matches[0].nested.matchScore).toBeNull();
    expect(out.matches[1].relevance_score).toBeNull();
    expect(out.summary.avgSuccessScore).toBeNull();
    expect(out.matches.map((m) => m.program)).toEqual(["SNAP", "WIC"]);
    expect(out.matches[0].reasons).toEqual(["income"]);
    expect(out.summary.total).toBe(2);
  });

  it("never changes the object it was given", () => {
    const answer = { rows: [{ priorityScore: 4.2, label: "x" }] };
    const copy = JSON.parse(JSON.stringify(answer));
    withhold_estimate_scores("operationalWorkflow.reformCandidates", answer);
    expect(answer).toEqual(copy);
  });

  it("returns the same reference when there is nothing to withhold", () => {
    const answer = { rows: [{ completenessScore: 80, score: 3, when: new Date(0) }] };
    expect(withhold_estimate_scores("controlRoom.state", answer)).toBe(answer);
  });

  it("treats the generic name score as an estimate only on listed procedures", () => {
    const answer = { resources: [{ name: "Legal aid", score: 0.82 }] };
    const elsewhere = withhold_estimate_scores("intake.detect", answer) as typeof answer;
    const matcher = withhold_estimate_scores("supportMatcher.match", answer) as typeof answer;
    expect(elsewhere.resources[0].score).toBe(0.82);
    expect(matcher.resources[0].score).toBeNull();
    expect(matcher.resources[0].name).toBe("Legal aid");
  });

  it("leaves dates and other non-plain values alone", () => {
    const when = new Date("2026-12-21T00:00:00Z");
    const out = withhold_estimate_scores("x.y", { when, impactScore: 50 }) as { when: Date; impactScore: number | null };
    expect(out.when).toBe(when);
    expect(out.impactScore).toBeNull();
  });

  it("does not list measured values", () => {
    for (const measured of ["completenessScore", "freshnessScore", "coverageScore", "healthScore", "velocity_score"]) {
      expect(ESTIMATE_SCORE_FIELD_NAMES.has(measured)).toBe(false);
    }
  });
});

describe("the gate on real procedures", () => {
  const test_router = router({
    benefits: router({
      match: publicProcedure.query(() => ({ matches: [{ program: "SNAP", relevance_score: 9 }] })),
    }),
    operationalWorkflow: router({
      aggregateMemory: protectedProcedure.query(() => ({ avgSuccessScore: 55, strategies: [{ avgScore: 40, name: "s" }] })),
    }),
    enforcementIntel: router({
      scoreAllContradictions: publicProcedure.query(() => [{ id: 1, total_score: 77 }]),
      adminOnly: adminProcedure.query(() => ({ impactScore: 12 })),
    }),
  });

  it("withholds scores from a guest on a public procedure", async () => {
    const out = await test_router.createCaller(guest_ctx).benefits.match();
    expect(out.matches[0].relevance_score).toBeNull();
    expect(out.matches[0].program).toBe("SNAP");
  });

  it("withholds scores from a signed-in reader who is not an admin", async () => {
    const out = await test_router.createCaller(reader_ctx).operationalWorkflow.aggregateMemory();
    expect(out.avgSuccessScore).toBeNull();
    expect(out.strategies[0].avgScore).toBeNull();
    expect(out.strategies[0].name).toBe("s");
  });

  it("gives a real admin the scores", async () => {
    const caller = test_router.createCaller(admin_ctx);
    expect((await caller.benefits.match()).matches[0].relevance_score).toBe(9);
    expect((await caller.operationalWorkflow.aggregateMemory()).avgSuccessScore).toBe(55);
    expect((await caller.enforcementIntel.scoreAllContradictions())[0].total_score).toBe(77);
    expect((await caller.enforcementIntel.adminOnly()).impactScore).toBe(12);
  });

  it("refuses score-only procedures to anyone but a real admin", async () => {
    expect(ESTIMATE_SCORE_ONLY_PATHS.has("enforcementIntel.scoreAllContradictions")).toBe(true);
    await expect(test_router.createCaller(guest_ctx).enforcementIntel.scoreAllContradictions())
      .rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(test_router.createCaller(reader_ctx).enforcementIntel.scoreAllContradictions())
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(test_router.createCaller(guest_ctx).enforcementIntel.scoreAllContradictions())
      .rejects.toBeInstanceOf(TRPCError);
  });
});
