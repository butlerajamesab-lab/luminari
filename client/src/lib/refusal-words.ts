import type { TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "../../../server/routers";
import { server_refusal } from "./server-refusal";

const WORDS: Readonly<Record<string, string>> = {
  sign_in: "Sign in to see this.",
  not_admitted: "Your account can't see this yet.",
};

/**
 * The front gate answers before the lookup does, in its own shape, and the page then
 * showed "Unable to transform response from server". This puts it in plain words.
 */
export const plain_refusal_words: TRPCLink<AppRouter> = () => ({ next, op }) => observable(observer => next(op).subscribe({
  next: value => observer.next(value),
  complete: () => observer.complete(),
  error: error => {
    const words = error.data ? undefined : WORDS[server_refusal(error) ?? ""];
    if (words) error.message = words;
    observer.error(error);
  },
}));
