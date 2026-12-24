import { beforeAll, describe, expect, it } from "vitest";
import { appRouter } from "../routers";
import { CASE_ACCESS_STEPS } from "./case-access";
import { MEMBER_OPEN_ACTIONS } from "./member-open-actions";
import { adminProcedure } from "./trpc";
import { isAdminOnlyTrpcProcedure } from "./trpc-service-admin-middleware";

/**
 * Who may change what, checked on the real router.
 *
 * Each action keeps its own real access checks. Only its last step (the work
 * itself) and its form validation are taken off, so nothing here reads or
 * writes a database and an answer of "reached" means the caller got past
 * every access check. The question of whose case it is needs a database, so
 * case-access.test.ts asks that one.
 */

type Middleware = ((opts: any) => Promise<unknown>) & { _type?: string };
type Action = {
  (opts: unknown): Promise<unknown>;
  _def: { type: string; middlewares: Middleware[] };
};

const REACHED = "reached";
const admin_check = (adminProcedure as unknown as Action)._def.middlewares.at(-1)!;

const mutations = Object.entries(
  appRouter._def.procedures as unknown as Record<string, Action>,
).filter(([, action]) => action._def.type === "mutation");

const needs_admin = (action: Action) => action._def.middlewares.includes(admin_check);
const admin_actions = mutations.filter(([, action]) => needs_admin(action)).map(([path]) => path);
const open_actions = mutations
  .filter(([path, action]) => !needs_admin(action) && !isAdminOnlyTrpcProcedure(path))
  .map(([path]) => path);
const listed_actions = Object.values(MEMBER_OPEN_ACTIONS).flatMap((group) => [...group.actions]);

const profile = (role: "user" | "admin") => ({
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id: role === "admin" ? 1 : 2, role, name: `Test ${role}`, login_method: "supabase" },
});
const callers = {
  signed_out: { auth: { auth_status: "unauthenticated" }, user: null },
  member: profile("user"),
  admin: profile("admin"),
};

const by_path = new Map(mutations);

async function answer(path: string, caller: keyof typeof callers): Promise<string> {
  const action = by_path.get(path);
  if (!action) return "no such action";
  try {
    return String(await action({
      ctx: { req: { headers: {} }, res: {}, ...callers[caller] },
      path,
      type: "mutation",
      getRawInput: async () => undefined,
      signal: undefined,
      batchIndex: 0,
    }));
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

async function answers(paths: readonly string[], caller: keyof typeof callers) {
  return Object.fromEntries(
    await Promise.all(paths.map(async (path) => [path, await answer(path, caller)] as const)),
  );
}
const all = (paths: readonly string[], expected: string) =>
  Object.fromEntries(paths.map((path) => [path, expected]));

beforeAll(() => {
  for (const [, action] of mutations) {
    const checks = action._def.middlewares.slice(0, -1)
      .filter((step) => step._type !== "input" && !CASE_ACCESS_STEPS.has(step));
    action._def.middlewares = [
      ...checks,
      async ({ ctx }) => ({ ok: true, data: REACHED, marker: "middlewareMarker", ctx }),
    ];
  }
});

describe("actions on shared records are for administrators", () => {
  it("covers the shared records the audit named", () => {
    expect(admin_actions).toEqual(expect.arrayContaining([
      "campaignEngine.advanceStage",
      "campaignEngine.recordOutcome",
      "reformPackage.regenerate",
      "reformPackage.updateStatus",
      "governedAlerting.runEvaluation",
      "enginesV4.checkAlerts",
      "enginesV4.processDeliveries",
    ]));
    for (const namespace of ["campaignEngine.", "reformPackage."]) {
      expect(open_actions.filter((path) => path.startsWith(namespace))).toEqual([]);
    }
  });

  it("refuses an ordinary account on every one of them", async () => {
    expect(admin_actions.length).toBeGreaterThan(0);
    expect(await answers(admin_actions, "member")).toEqual(all(admin_actions, "FORBIDDEN"));
  });

  it("refuses a signed-out visitor on every one of them", async () => {
    expect(await answers(admin_actions, "signed_out")).toEqual(all(admin_actions, "UNAUTHORIZED"));
  });

  it("still lets an administrator through, except where a second lock already stood", async () => {
    const received = await answers(admin_actions, "admin");
    const stopped = Object.entries(received).filter(([, result]) => result !== REACHED);

    // Council pages also ask an administrator for two-step sign-in, and these
    // two groups hold actions that are switched off for everyone.
    const second_locks = [
      ["tribal_council_gate.admin.", "FORBIDDEN"],
      ["civicGenome.", "SERVICE_UNAVAILABLE"],
      ["s76.execution.", "SERVICE_UNAVAILABLE"],
    ] as const;
    const unexplained = stopped.filter(([path, result]) =>
      !second_locks.some(([prefix, expected]) => path.startsWith(prefix) && result === expected));
    expect(unexplained).toEqual([]);
  });
});

describe("actions open to an ordinary account are a written decision", () => {
  it("lists every open action once, and nothing that is closed or gone", () => {
    expect([...listed_actions].sort()).toEqual([...open_actions].sort());
  });

  it("still lets a person use their own records and cases", async () => {
    const own = [
      ...MEMBER_OPEN_ACTIONS.own_record.actions,
      ...MEMBER_OPEN_ACTIONS.own_case.actions,
    ];
    expect(await answers(own, "member")).toEqual(all(own, REACHED));
  });
});
