import type { ReactNode } from "react";
import { Link } from "wouter";
import { CLOSED_PARTS } from "@shared/closed-parts";

/**
 * Shows a part of a page, or, while that part is closed, the sentence that says so.
 * `with_link` leaves the link out when it wouldn't lead this person to the right place.
 */
export function WhenOpen({ part, with_link = true, children }: { part: string; with_link?: boolean; children: ReactNode }) {
  const closed = CLOSED_PARTS[part];
  if (!closed) return <>{children}</>;
  return (
    <div role="status" className="rounded-lg border border-white/15 bg-white/5 p-5 text-base leading-relaxed text-slate-200">
      <p>{closed.words}</p>
      {closed.link && with_link && (
        <Link href={closed.link.href} className="mt-3 inline-flex min-h-11 items-center font-medium text-teal-300 underline underline-offset-4 hover:text-teal-200">
          {closed.link.label}
        </Link>
      )}
    </div>
  );
}
