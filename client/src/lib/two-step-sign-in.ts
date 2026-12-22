import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Two-step sign-in with an authenticator app, on Supabase Auth.
 *
 * The tribal council gate (server/routers/tribal-council-gate-router.ts)
 * answers only sessions at assurance level aal2. This is the way to reach
 * aal2. It changes nothing about who the gate lets in.
 *
 * The page is off unless the build sets VITE_LIGHTHOUSE_TWO_STEP_SIGNIN to
 * exactly "true".
 *
 * Supabase has no recovery codes: the documented fallback is a second
 * authenticator. See docs/TWO_STEP_SIGN_IN_RECOVERY.md.
 */
export const TWO_STEP_SIGN_IN_PATH = "/two-step-sign-in";

export type two_step_auth = Pick<SupabaseClient["auth"], "getSession" | "refreshSession" | "mfa">;
export type two_step_status = "signed_out" | "needs_setup" | "needs_code" | "verified";
export type authenticator = { id: string; name: string; added_at: string };
export type two_step_state = { status: two_step_status; authenticators: authenticator[] };
export type pending_enrollment = { factor_id: string; qr_code: string; setup_key: string };

export function two_step_sign_in_enabled(environment: Record<string, string | boolean | undefined>): boolean {
  return environment.VITE_LIGHTHOUSE_TWO_STEP_SIGNIN === "true";
}

/** Link to the page that brings the person back to return_path once verified. */
export function two_step_sign_in_url(return_path: string): string {
  return `${TWO_STEP_SIGN_IN_PATH}?${new URLSearchParams({ redirect: return_path }).toString()}`;
}

/** The redirect in a query string, or null unless it stays on this site and leaves this page. */
export function read_return_path(search: string): string | null {
  const requested = new URLSearchParams(search).get("redirect");
  if (!requested || !requested.startsWith("/")) return null;
  const base = "https://lighthouse.invalid";
  try {
    const parsed = new URL(requested, base);
    if (parsed.origin !== base || parsed.pathname === TWO_STEP_SIGN_IN_PATH) return null;
    // A path such as /.//host normalizes to //host, which a browser reads as another site.
    if (parsed.pathname.startsWith("//")) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function normalize_code(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

export async function read_two_step_state(auth: two_step_auth): Promise<two_step_state> {
  const { data: current, error: session_error } = await auth.getSession();
  if (session_error) throw session_error;
  if (!current.session) return { status: "signed_out", authenticators: [] };

  const { data: factors, error: factors_error } = await auth.mfa.listFactors();
  if (factors_error) throw factors_error;
  const authenticators = factors.totp.map((factor) => ({
    id: factor.id,
    name: factor.friendly_name || "Authenticator",
    added_at: factor.created_at,
  }));
  if (authenticators.length === 0) return { status: "needs_setup", authenticators };

  const { data: level, error: level_error } = await auth.mfa.getAuthenticatorAssuranceLevel();
  if (level_error) throw level_error;
  return { status: level.currentLevel === "aal2" ? "verified" : "needs_code", authenticators };
}

/** Starts adding an authenticator. It counts only after verify_code succeeds. */
export async function start_enrollment(auth: two_step_auth, name: string): Promise<pending_enrollment> {
  const { data: factors, error: factors_error } = await auth.mfa.listFactors();
  if (factors_error) throw factors_error;
  // An abandoned setup keeps its name and would block this one. Only unfinished ones are cleared.
  for (const factor of factors.all) {
    if (factor.factor_type !== "totp" || factor.status !== "unverified") continue;
    const { error } = await auth.mfa.unenroll({ factorId: factor.id });
    if (error) throw error;
  }
  const { data, error } = await auth.mfa.enroll({
    factorType: "totp",
    friendlyName: name.trim(),
    issuer: "Luminari Lighthouse",
  });
  if (error) throw error;
  return { factor_id: data.id, qr_code: data.totp.qr_code, setup_key: data.totp.secret };
}

export async function verify_code(auth: two_step_auth, factor_id: string, code: string): Promise<void> {
  const { error } = await auth.mfa.challengeAndVerify({ factorId: factor_id, code });
  if (error) throw error;
}

export async function remove_authenticator(auth: two_step_auth, factor_id: string): Promise<void> {
  const { error } = await auth.mfa.unenroll({ factorId: factor_id });
  if (error) throw error;
  // Without a refresh the old token would keep claiming aal2 until it expires.
  const { error: refresh_error } = await auth.refreshSession();
  if (refresh_error) throw refresh_error;
}

const ERROR_MESSAGES: Record<string, string> = {
  mfa_verification_failed: "That code didn't match. Wait for the next code in your app and enter it here.",
  mfa_challenge_expired: "That code took too long to arrive. Enter the newest code from your app.",
  mfa_factor_name_conflict: "You already have an authenticator with that name. Give this one a different name.",
  too_many_enrolled_mfa_factors: "This account has the most authenticators it can hold. Remove one, then add the new one.",
  insufficient_aal: "Enter a code from an authenticator you already have first, then try again.",
  over_request_rate_limit: "Too many tries in a short time. Wait a minute, then try again.",
  mfa_totp_enroll_not_enabled: "Adding an authenticator is turned off in Lighthouse's sign-in settings.",
  mfa_totp_verify_not_enabled: "Checking codes is turned off in Lighthouse's sign-in settings.",
};

export function two_step_error_message(failure: unknown): string {
  const code = (failure as { code?: unknown } | null)?.code;
  if (typeof code === "string" && Object.hasOwn(ERROR_MESSAGES, code)) return ERROR_MESSAGES[code];
  return "Lighthouse couldn't reach the sign-in service. Check your connection and try again.";
}
