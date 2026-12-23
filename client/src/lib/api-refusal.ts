import { useSyncExternalStore } from "react";

/** Why the server's front gate (server/_core/invite-only-gate.ts) refused a page's data. */
export type ApiRefusal = "sign_in_required" | "not_admitted";

let refused: { reason: ApiRefusal; pathname: string } | null = null;
const listeners = new Set<() => void>();

const REASON_BY_ERROR: Readonly<Record<string, ApiRefusal>> = {
  invite_only_sign_in_required: "sign_in_required",
  invite_only_not_invited: "not_admitted",
};

/** Remembers a refusal for the page it happened on. Leaves the response unread for its caller. */
export async function note_api_refusal(response: Response, pathname: string): Promise<void> {
  if (response.status !== 401 && response.status !== 403) return;
  const body = await response.clone().json().catch(() => null);
  const error = body?.error;
  if (typeof error !== "string" || !Object.hasOwn(REASON_BY_ERROR, error)) return;
  refused = { reason: REASON_BY_ERROR[error], pathname };
  listeners.forEach(listener => listener());
}

/** After signing in, here or in another tab, "sign in" is no longer the answer. */
export function forget_sign_in_refusal(): void {
  if (refused?.reason !== "sign_in_required") return;
  refused = null;
  listeners.forEach(listener => listener());
}

export function api_refusal_for(pathname: string): ApiRefusal | null {
  return refused?.pathname === pathname ? refused.reason : null;
}

export function useApiRefusal(pathname: string): ApiRefusal | null {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => api_refusal_for(pathname),
  );
}
