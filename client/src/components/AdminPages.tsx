import type { ReactNode } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { getLoginUrl } from "@/const";
import { useAuth } from "@/core/hooks/useAuth";
import { is_admin_page } from "@/lib/admin-pages";

/** Shows an administrator's page only to the administrator. Every other page passes through. */
export function AdminPages({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { user, loading, role_loading } = useAuth();
  if (!is_admin_page(location) || user?.role === "admin") return <>{children}</>;
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      {loading || role_loading ? (
        <p role="status" className="text-base text-muted-foreground">Checking your account...</p>
      ) : (
        <>
          <h1 className="text-xl font-semibold">This page is for the Lighthouse administrator.</h1>
          {!user && <Button asChild className="min-h-11"><a href={getLoginUrl()}>Sign in</a></Button>}
          <a className="inline-flex min-h-11 items-center underline underline-offset-4" href="/lighthouse">Go to Lighthouse</a>
        </>
      )}
    </main>
  );
}
