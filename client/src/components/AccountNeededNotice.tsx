import { useLocation } from "wouter";
import { getLoginUrl } from "@/const";
import { useApiRefusal, type ApiRefusal } from "@/lib/api-refusal";

const LINK_CLASS = "inline-flex min-h-11 items-center rounded-md border border-border px-4 font-medium hover:underline";

export function AccountNeededMessage({ reason }: { reason: ApiRefusal }) {
  const sign_in_url = getLoginUrl();
  return (
    <section aria-label="Account needed" role="status" className="border-b border-border bg-card px-4 py-4 text-base text-foreground">
      <div className="mx-auto max-w-3xl space-y-3">
        {reason === "sign_in_required" ? (
          <>
            <p>Some of this page only loads when you're signed in, so parts of it may look empty. An account is free, and you'll come back to this page.</p>
            <div className="flex flex-wrap gap-3">
              <a className={LINK_CLASS} href={`${sign_in_url}&mode=signup`}>Make a free account</a>
              <a className={LINK_CLASS} href={sign_in_url}>Sign in</a>
            </div>
          </>
        ) : (
          <p>You're signed in, but your account can't open this page's information yet, so parts of it may look empty.</p>
        )}
        <p className="text-sm text-muted-foreground">
          Need help now? Call <a className="underline" href="tel:211">211</a> for local help, or <a className="underline" href="tel:911">911</a> in an emergency.
        </p>
      </div>
    </section>
  );
}

/** Says why a page looks empty when the server refused its data, instead of leaving it on "Loading...". */
export function AccountNeededNotice() {
  const [pathname] = useLocation();
  const reason = useApiRefusal(pathname);
  if (!reason || pathname === "/login" || pathname.startsWith("/invite/")) return null;
  return <AccountNeededMessage reason={reason} />;
}
