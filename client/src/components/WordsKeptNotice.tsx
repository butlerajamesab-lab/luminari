import { useEffect, useRef } from "react";
import { Link } from "wouter";
import { getLoginUrl } from "@/const";
import type { ServerRefusal } from "@/lib/server-refusal";

const LINK_CLASS = "inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm font-medium underline-offset-4 hover:underline";

const WHY: Readonly<Record<ServerRefusal, string>> = {
  sign_in: "You need to be signed in before Lighthouse can answer.",
  not_admitted: "You're signed in, but your account can't use this part yet.",
  no_answer: "Lighthouse didn't answer just now. You can try again.",
};

/** Shown when a person's words got no answer: why, that the words are still here, and where help is without an account. */
export function WordsKeptNotice({ reason, return_path, on_retry }: {
  reason: ServerRefusal;
  /** Where signing in brings them back to. It never holds what they typed. */
  return_path: string;
  on_retry?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, []);
  return (
    <div ref={box} role="alert" className="scroll-mb-28 space-y-3 rounded-lg border border-border bg-card p-4 text-sm text-foreground">
      <p>{WHY[reason]} What you wrote is still in this tab{reason === "sign_in" ? ", and signing in brings you back to it" : ""}.</p>
      <p>Find Help works without an account. It shows who to call.</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/find-help" className={LINK_CLASS}>Open Find Help</Link>
        {reason === "sign_in" && <a href={getLoginUrl(return_path)} className={LINK_CLASS}>Sign in</a>}
        {reason === "no_answer" && on_retry && <button type="button" onClick={on_retry} className={LINK_CLASS}>Try again</button>}
      </div>
    </div>
  );
}
