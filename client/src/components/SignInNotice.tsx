import type { ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { getLoginUrl } from "@/const";
import { useAuth } from "@/core/hooks/useAuth";
import { use_page_refusal, type PageRefusal } from "@/lib/page-refusal";

const LINK_CLASS = "inline-flex min-h-11 shrink-0 items-center rounded-md border border-border px-4 text-sm font-medium underline-offset-4 hover:underline";

/** Signing in brings the person back to this page. */
function use_sign_in_url(): string {
  const [path] = useLocation();
  const search = useSearch();
  return getLoginUrl(search ? `${path}?${search}` : path);
}

export function SignInMessage({ reason }: { reason: PageRefusal }) {
  const sign_in_url = use_sign_in_url();
  return (
    <section aria-label="Why parts of this page are empty" role="status" className="border-b border-border bg-card px-4 py-3 text-sm text-foreground">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
        {reason === "sign_in" ? (
          <>
            <p className="min-w-0 flex-1 basis-60">Parts of this page are empty because you're not signed in.</p>
            <a className={LINK_CLASS} href={sign_in_url}>Sign in</a>
          </>
        ) : <p>Parts of this page are empty because your account can't see them yet.</p>}
      </div>
    </section>
  );
}

/** Says why a page looks empty when the server refused its lookups. */
export function SignInNotice() {
  const [pathname] = useLocation();
  const reason = use_page_refusal(pathname);
  if (!reason || pathname === "/login" || pathname.startsWith("/invite/")) return null;
  return <SignInMessage reason={reason} />;
}

/**
 * Goes around the words a page shows when it has nothing. A visitor is told to sign in,
 * because the page can't know whether there is nothing.
 */
export function AfterSignIn({ to_see, children }: { to_see: string; children: ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  const sign_in_url = use_sign_in_url();
  if (loading) return null;
  if (isAuthenticated) return <>{children}</>;
  return <p className="text-sm text-muted-foreground"><a className="font-medium text-foreground underline underline-offset-4" href={sign_in_url}>Sign in</a> to see {to_see}.</p>;
}
