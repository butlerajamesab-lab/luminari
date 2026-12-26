import { useSyncExternalStore } from "react";
import { server_refusal } from "./server-refusal";

/** Why a page is missing what it was meant to show. */
export type PageRefusal = "sign_in" | "not_admitted";

let refused: { reason: PageRefusal; pathname: string } | null = null;
const listeners = new Set<() => void>();
const tell_everyone = () => listeners.forEach(listener => listener());

/** Remembers that a page's lookup was refused for want of an account. Other errors are the page's own to explain. */
export function note_page_refusal(error: unknown, pathname: string): void {
  const reason = server_refusal(error);
  if (reason !== "sign_in" && reason !== "not_admitted") return;
  refused = { reason, pathname };
  tell_everyone();
}

/** After signing in, here or in another tab, "sign in" is no longer the answer. */
export function forget_sign_in_refusal(): void {
  if (refused?.reason !== "sign_in") return;
  refused = null;
  tell_everyone();
}

export const page_refusal = (pathname: string): PageRefusal | null => refused?.pathname === pathname ? refused.reason : null;

export function use_page_refusal(pathname: string): PageRefusal | null {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => page_refusal(pathname),
    () => page_refusal(pathname),
  );
}
