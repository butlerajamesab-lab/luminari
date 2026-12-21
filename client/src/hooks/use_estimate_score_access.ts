import { useAuth } from "@/core/hooks/useAuth";

/**
 * Estimate scores (how strong, likely, relevant or severe something is)
 * are shown only to a real admin sign-in. Public browsing and ordinary
 * accounts do not see them, and the server withholds the values from
 * their answers (server/_core/estimate-score-gate.ts).
 */
export function use_estimate_score_access(): boolean {
  const { user, isAuthenticated } = useAuth();
  return isAuthenticated && user?.role === "admin";
}

export const ESTIMATE_SCORE_ACCESS_NOTICE =
  "Scores on this page are estimates. They are shown only to a signed-in admin and are not published.";
