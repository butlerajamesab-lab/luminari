/**
 * The link in the sign-up confirmation email. Without it Supabase uses the
 * project's Site URL. It opens the sign-in page again with everything the
 * person arrived with (the page they came for, or the sister site), marked so
 * the page can finish signing them in. The address must also be on Supabase's
 * redirect list.
 */
export function email_link_url(location: Pick<Location, "origin" | "search">): string {
  const params = new URLSearchParams(location.search);
  params.delete("mode");
  params.set("interactive", "1");
  params.set("email_link", "1");
  return `${location.origin}/login?${params}`;
}

export function is_email_link_return(search: string): boolean {
  return new URLSearchParams(search).get("email_link") === "1";
}

/** Supabase puts an expired or used link's error in the address it returns to. */
export function email_link_failed(location: Pick<Location, "search" | "hash">): boolean {
  return new URLSearchParams(location.search).has("error") || new URLSearchParams(location.hash.slice(1)).has("error");
}
