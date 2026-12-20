/**
 * Lighthouse front door (login plan step 3, decided 2026-12-07: Lighthouse is
 * the only way in). Off unless the build sets VITE_LIGHTHOUSE_REQUIRE_SIGNIN to
 * exactly "true". When on, a visitor with no session is sent to the sign-in
 * page before any page loads, including /civic-genome and /docket. The server
 * gate (LIGHTHOUSE_REQUIRE_SIGNIN) is what protects the data; this only keeps
 * signed-out visitors from landing on empty pages.
 */
type front_door_env = Record<string, string | boolean | undefined>;

export function front_door_enabled(environment: front_door_env): boolean {
  return environment.VITE_LIGHTHOUSE_REQUIRE_SIGNIN === "true";
}

/** Pages a signed-out visitor needs in order to sign in or redeem an invite. */
export function is_front_door_open_page(pathname: string): boolean {
  const path = pathname.replace(/\/{2,}/g, "/").toLowerCase();
  return path === "/login" || path.startsWith("/login/") || path.startsWith("/invite/");
}

/**
 * Where to send the visitor before the app loads, or null to load it.
 * has_session is checked only when the page is gated.
 */
export async function front_door_redirect(
  environment: front_door_env,
  pathname: string,
  has_session: () => Promise<boolean>,
  login_url: () => string,
): Promise<string | null> {
  if (!front_door_enabled(environment) || is_front_door_open_page(pathname)) return null;
  let signed_in = false;
  try {
    signed_in = await has_session();
  } catch {
    signed_in = false;
  }
  return signed_in ? null : login_url();
}
