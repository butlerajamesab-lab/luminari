import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "@shared/const";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import type { RuntimeUser } from "./user-resolver";
import {
  ESTIMATE_SCORE_ONLY_PATHS,
  can_view_estimate_scores,
  withhold_estimate_scores,
} from "./estimate-score-gate";
import { correct_number_in, is_a_persons_own_file } from "./corrected-number";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const middleware = t.middleware;

/**
 * Outermost step of every procedure: estimate scores go only to a real
 * admin sign-in. It reads the caller's own session, before the
 * public reader below stands in for a caller who hasn't signed in.
 */
const estimate_score_gate = t.middleware(async (opts) => {
  const allowed = can_view_estimate_scores(opts.ctx);
  if (!allowed && ESTIMATE_SCORE_ONLY_PATHS.has(opts.path)) {
    throw new TRPCError({
      code: opts.ctx.user ? "FORBIDDEN" : "UNAUTHORIZED",
      message: opts.ctx.user ? NOT_ADMIN_ERR_MSG : UNAUTHED_ERR_MSG,
    });
  }
  const result = await opts.next();
  if (allowed || !result.ok) return result;
  return { ...result, data: withhold_estimate_scores(opts.path, result.data) };
});

/** Every answer passes here, so no page or letter gives the wrong hotline number while stored rows still hold it. */
const corrected_number = t.middleware(async (opts) => {
  const result = await opts.next();
  if (!result.ok || is_a_persons_own_file(opts.path)) return result;
  return { ...result, data: correct_number_in(result.data) };
});

const base_procedure = t.procedure.use(estimate_score_gate).use(corrected_number);

export const publicProcedure = base_procedure;

const unresolvedProfileMessage =
  "Authenticated Supabase identity requires a resolved runtime profile for this operation.";

const PUBLIC_READING_ENABLED = process.env.SINGLE_OPERATOR_PUBLIC_READ === "1";

/**
 * Everything public reading may open for a caller who hasn't signed in. All of
 * it is reference data: names of states, subjects and kinds of claim, the same
 * for everyone. Anything not named here is refused, so a new lookup stays
 * closed until someone adds it. Never add one that reads a case, a person, a
 * file, or anything only the admin may see.
 */
export const PUBLIC_REFERENCE_LOOKUPS: ReadonlySet<string> = new Set([
  "claimValidation.claimTypes",
  "knowledgeIngestion.getDomains",
  "knowledgeIngestion.getJurisdictions",
  "proceduralPathEngine.availableClaimTypes",
  "proceduralPathEngine.availableJurisdictions",
  "proceduralPathEngine.claimTypes",
  "proceduralPathEngine.jurisdictions",
]);

/** Stands in for a caller who hasn't signed in. It is nobody's account and never an admin. */
const PUBLIC_READER: RuntimeUser = {
  id: 0,
  open_id: null,
  name: "Public reader",
  email: null,
  login_method: "single_operator_public_read",
  role: "user",
  plan: "free",
  created_at: 0,
  updated_at: 0,
  last_signed_in: 0,
};

function public_reader_for(opts: { type: string; path: string }): RuntimeUser | null {
  if (!PUBLIC_READING_ENABLED || opts.type !== "query") return null;
  return PUBLIC_REFERENCE_LOOKUPS.has(opts.path) ? PUBLIC_READER : null;
}

const requireAuthenticated = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (ctx.auth.auth_status === "unauthenticated") {
    const reader = public_reader_for(opts);
    if (reader) {
      return next({ ctx: { ...ctx, user: reader } });
    }
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: UNAUTHED_ERR_MSG,
    });
  }

  return next({ ctx });
});

export const authenticatedProcedure = base_procedure.use(requireAuthenticated);

const requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    const reader = public_reader_for(opts);
    if (reader) {
      return next({
        ctx: {
          ...ctx,
          user: reader,
        },
      });
    }
    throw new TRPCError({
      code:
        ctx.auth.auth_status === "authenticated_profile_unresolved"
          ? "FORBIDDEN"
          : "UNAUTHORIZED",
      message:
        ctx.auth.auth_status === "authenticated_profile_unresolved"
          ? unresolvedProfileMessage
          : UNAUTHED_ERR_MSG,
    });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = base_procedure.use(requireUser);

const requireAdmin = t.middleware(async (opts) => {
  const { ctx, next } = opts;
  const user = ctx.user;

  if (!user) {
    throw new TRPCError({
      code:
        ctx.auth.auth_status === "authenticated_profile_unresolved"
          ? "FORBIDDEN"
          : "UNAUTHORIZED",
      message:
        ctx.auth.auth_status === "authenticated_profile_unresolved"
          ? unresolvedProfileMessage
          : UNAUTHED_ERR_MSG,
    });
  }

  if (user.role !== "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: NOT_ADMIN_ERR_MSG,
    });
  }

  return next({
    ctx: {
      ...ctx,
      user,
    },
  });
});

export const adminProcedure = base_procedure.use(requireAdmin);

/**
 * Gate-content guard (Gate B Kernel 2 exposure closure, 2026-11-20).
 *
 * The public reader above stands in for a signed-out caller on the lookups
 * named in PUBLIC_REFERENCE_LOOKUPS when SINGLE_OPERATOR_PUBLIC_READ=1. That
 * mode must never become a public path to unreviewed governed content:
 * procedures that return observation-candidate / review-hold signal content,
 * or a private file, call this guard first, so they need a real authenticated
 * session whatever that list says. (The public reader is the only user
 * carrying login_method "single_operator_public_read"; a real session is
 * unaffected.)
 */
export function assertGateContentAccess(ctx: {
  user?: RuntimeUser | null;
}): void {
  if (!ctx.user || ctx.user.login_method === "single_operator_public_read") {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: UNAUTHED_ERR_MSG,
    });
  }
}
