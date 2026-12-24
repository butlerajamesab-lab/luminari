import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createContext, resolve_user_for_procedure, handoff_admitted_invite_gate_context } from "./context";
import { has_valid_system_read_token } from "./express-admin-middleware";
import { has_test_authorization } from "../routes/prism-verification-router";
import { error_kind } from "./error-words";

/**
 * Invite-only gate for the whole API while Lighthouse is being built.
 *
 * Off unless LIGHTHOUSE_INVITE_ONLY is exactly "true". When on, every /api
 * request needs a signed-in user whose role is in LIGHTHOUSE_INVITE_ONLY_ROLES
 * (comma-separated, default "admin"). Invite redemption sets a user's role, so
 * an invite with a listed target_role is what lets someone in.
 *
 * Left open: liveness checks, the invite redemption route, the OAuth stub,
 * the Stripe webhook (signature-verified on its own), and the tRPC session
 * lookup (auth.me) plus logout, so the sign-in page can work.
 * The exact Atlas transport POST endpoints delegate authentication to their
 * existing scoped bridge-token handlers; they never require a human session.
 * Turning the env off restores the previous behavior exactly.
 */
const OPEN_PATHS = new Set([
  "/api/health",
  "/api/runtime-build",
  "/api/stripe/webhook",
]);
const ATLAS_BRIDGE_POST_PATHS = new Set([
  "/api/atlas-domain3/receipt",
  "/api/atlas-domain3/retirement",
  "/api/atlas-domain3/streams",
]);

// Exact method and raw path only: no prefix or header-based bypass. The
// receiving router must independently authenticate the scoped bridge token.
export function is_atlas_bridge_transport(method: string, pathname: string): boolean {
  return method === "POST" && ATLAS_BRIDGE_POST_PATHS.has(pathname);
}

const OPEN_PREFIXES = ["/api/invites/", "/api/oauth/"];
// Invite onboarding needs these before the invite grants a role:
// InviteLanding validates the token, bootstrap creates the signed-in profile.
const OPEN_TRPC_PROCEDURES = new Set(["auth.me", "auth.logout", "auth.bootstrap", "invites.validate"]);

/**
 * Front door (login plan step 3, decided 2026-12-07: Lighthouse is the only way
 * in). Off unless LIGHTHOUSE_REQUIRE_SIGNIN is exactly "true". When on, every
 * /api request needs a signed-in account of any role, so free accounts made on
 * the sign-in page get in. The invite-only switch, when also on, stays stricter
 * and wins. The same open paths stay open.
 */
export function signin_required_enabled(environment: NodeJS.ProcessEnv = process.env): boolean {
  return environment.LIGHTHOUSE_REQUIRE_SIGNIN === "true";
}

export function gate_enabled(environment: NodeJS.ProcessEnv = process.env): boolean {
  return invite_only_enabled(environment) || signin_required_enabled(environment);
}

/** Roles admitted: the invite-only list when that switch is on, otherwise any role. */
export function admitted_roles(environment: NodeJS.ProcessEnv = process.env): Set<string> | null {
  return invite_only_enabled(environment) ? invite_only_roles(environment) : null;
}

// Lighthouse's own background workers call these over loopback with no
// session (server/docket-state-cache-warmer.ts, server/prism-rosetta-worker.ts).
const LOOPBACK_WORKER_PATHS: Array<{ method: string; pattern: RegExp }> = [
  { method: "GET", pattern: /^\/api\/docket\/cache-status$/ },
  { method: "POST", pattern: /^\/api\/docket\/warm-state$/ },
  { method: "GET", pattern: /^\/api\/docket\/bill\/[A-Za-z0-9_-]+$/ },
];
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * True only for a direct loopback connection (no proxy hop) to one of the
 * worker paths. Requests from the internet arrive through Render's proxy, so
 * their socket address is never loopback and they carry x-forwarded-for.
 */
export function is_loopback_worker_request(
  method: string,
  raw_pathname: string,
  remote_address: string | undefined,
  forwarded_for: string | string[] | undefined,
): boolean {
  if (!remote_address || !LOOPBACK_ADDRESSES.has(remote_address)) return false;
  if (forwarded_for !== undefined) return false;
  return LOOPBACK_WORKER_PATHS.some(entry => entry.method === method && entry.pattern.test(raw_pathname));
}

export function invite_only_enabled(environment: NodeJS.ProcessEnv = process.env): boolean {
  return environment.LIGHTHOUSE_INVITE_ONLY === "true";
}

export function invite_only_roles(environment: NodeJS.ProcessEnv = process.env): Set<string> {
  const raw = environment.LIGHTHOUSE_INVITE_ONLY_ROLES?.trim() || "admin";
  return new Set(raw.split(",").map(role => role.trim()).filter(Boolean));
}

/** tRPC procedure names in a (possibly batched) /api/trpc/<a,b,c> path. */
export function trpc_procedures(pathname: string): string[] {
  const path = normalize_path(pathname);
  const rest = path.slice("/api/trpc/".length);
  if (!path.startsWith("/api/trpc/") || !rest) return [];
  let decoded: string;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    return ["<malformed>"]; // never matches the open list, so it stays gated
  }
  return decoded.split(",").map(name => name.trim()).filter(Boolean);
}

/**
 * Express routing is case-insensitive and tolerant of repeated slashes, so
 * classify on the same shape it dispatches on (/API//trpc reaches /api/trpc).
 */
export function normalize_path(pathname: string): string {
  return pathname.replace(/\/{2,}/g, "/").toLowerCase();
}

export function is_open_path(raw_pathname: string): boolean {
  const pathname = normalize_path(raw_pathname);
  if (!pathname.startsWith("/api/") && pathname !== "/api") return true; // the SPA shell itself; data comes only through /api
  if (OPEN_PATHS.has(pathname)) return true;
  if (OPEN_PREFIXES.some(prefix => pathname.startsWith(prefix))) return true;
  const procedures = trpc_procedures(pathname);
  return procedures.length > 0 && procedures.every(name => OPEN_TRPC_PROCEDURES.has(name));
}

export const invite_only_gate: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (!gate_enabled()) return next();
  const pathname = req.originalUrl.split("?", 1)[0];
  try {
    if (is_open_path(pathname) || is_atlas_bridge_transport(req.method, pathname)) return next();
    if (is_loopback_worker_request(req.method, pathname, req.socket?.remoteAddress, req.headers["x-forwarded-for"])) {
      return next();
    }
    // Machine callers that hold their own route-scoped token (checked again by the route).
    if (has_valid_system_read_token(req)) return next();
    if (normalize_path(pathname).startsWith("/api/prism/") && has_test_authorization(req)) return next();
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const ctx = await createContext({ req, res } as any);
    const user = await resolve_user_for_procedure(ctx);
    if (!user) return res.status(401).json({ ok: false, error: "invite_only_sign_in_required" });
    const roles = admitted_roles();
    if (roles && !roles.has(String(user.role))) {
      return res.status(403).json({ ok: false, error: "invite_only_not_invited" });
    }
    handoff_admitted_invite_gate_context(ctx);
    return next();
  } catch (error) {
    console.warn("[SECURITY] invite_only_gate_failed", {
      method: req.method,
      path: pathname,
      error_class: error instanceof Error ? error.name.slice(0, 80) : typeof error,
    });
    return res.status(503).json({ ok: false, error: "authentication_temporarily_unavailable" });
  }
};
