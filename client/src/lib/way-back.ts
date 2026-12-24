import { useCase } from "@/contexts/CaseContext";
import { getLoginUrl } from "@/const";
import { useAuth } from "@/core/hooks/useAuth";

export type WayBack = { label: string; href: string };

/**
 * Where a person gets back to their own work, named for what it opens: the Control Room
 * of their one case, or the list of their cases. A visitor signs in on the way.
 */
export function way_back(signed_in: boolean, cases: readonly { id: number }[] | undefined): WayBack {
  if (!signed_in) return { label: "My cases", href: getLoginUrl("/cases") };
  return cases?.length === 1
    ? { label: "Control Room", href: `/cases/${cases[0].id}/control-room` }
    : { label: "My cases", href: "/cases" };
}

/** The Dashboard is the administrator's page, so only the administrator is offered it. */
export function use_ways_back(): WayBack[] {
  const { isAuthenticated, user } = useAuth();
  const { cases } = useCase();
  const own = way_back(isAuthenticated, cases);
  return user?.role === "admin" ? [own, { label: "Admin Dashboard", href: "/dashboard" }] : [own];
}
