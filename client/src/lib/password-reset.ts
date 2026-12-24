export const PASSWORD_RESET_PATH = "/login/reset";

/** The sign-in address, keeping where the person was headed before they got stuck. */
export function sign_in_url(search: string): string {
  const current = new URLSearchParams(search);
  const params = new URLSearchParams({ interactive: "1" });
  for (const name of ["redirect", "return_to"]) {
    const value = current.get(name);
    if (value) params.set(name, value);
  }
  return `/login?${params}`;
}

/**
 * The link in the reset email. The address must be on Supabase's redirect
 * list; otherwise Supabase uses the project's Site URL instead.
 */
export function reset_email_url(location: Pick<Location, "origin" | "search">): string {
  const params = new URLSearchParams(sign_in_url(location.search).split("?")[1]);
  params.delete("interactive");
  params.set("step", "new");
  return `${location.origin}${PASSWORD_RESET_PATH}?${params}`;
}

export function is_reset_email_return(search: string): boolean {
  return new URLSearchParams(search).get("step") === "new";
}

/** Supabase puts an expired or used link's error in the address it returns to. */
export function reset_link_failed(location: Pick<Location, "search" | "hash">): boolean {
  return new URLSearchParams(location.search).has("error") || new URLSearchParams(location.hash.slice(1)).has("error");
}
