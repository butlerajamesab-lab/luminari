import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import type { CaseFootholdData } from "@shared/find-help";
import { days_until, is_calendar_date, local_today } from "@shared/act-by-date";

function days_text(date: string): string {
  const days = days_until(date, local_today());
  if (days < 0) return "This date has passed. Call for help today.";
  if (days === 0) return "This is today.";
  return days === 1 ? "1 day left" : `${days} days left`;
}

function date_text(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

const FOUND_TEXT = {
  eviction: "What you wrote or uploaded mentions an eviction or a notice to move out.",
  story: "We picked the closest problem from what you wrote. You can change it on the next page.",
  none: "Pick your problem and your state, and we'll show who can help.",
} as const;

export function CaseFootholdView({ dates, find_help_path, found_in }: CaseFootholdData) {
  const readable_dates = dates.filter(item => is_calendar_date(item.date));
  return (
    <section aria-labelledby="case-foothold-title" className="space-y-4 rounded-lg border border-primary/40 bg-primary/5 p-5">
      <h2 id="case-foothold-title" className="text-lg font-semibold">Start here</h2>
      {readable_dates.map(item => (
        <div key={`${item.date}:${item.description}`}>
          <p className="text-sm text-muted-foreground">{item.description}</p>
          <p className="text-xl font-semibold">{date_text(item.date)}</p>
          <p className="text-sm">{days_text(item.date)}</p>
        </div>
      ))}
      {readable_dates.length > 0 && (
        <p className="text-xs text-muted-foreground">
          We haven't checked this date against the law. Check it against your papers.
        </p>
      )}
      <div className="space-y-2">
        <p className="text-sm">{FOUND_TEXT[found_in ?? "none"]}</p>
        <Link
          href={find_help_path}
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          See who to call and what to do next
        </Link>
      </div>
    </section>
  );
}

/** The date the person gave and the page with their next step. */
export function CaseFoothold({ case_id }: { case_id: number }) {
  const foothold = trpc.analyze.get_case_foothold.useQuery({ case_id }, { retry: false });
  if (foothold.error) {
    return (
      <p role="alert" className="rounded-lg border border-border p-4 text-sm">
        We couldn't load the date you gave. Your case is still saved.{" "}
        <Link href="/find-help" className="underline">Find help now</Link>.
      </p>
    );
  }
  return foothold.data ? <CaseFootholdView {...foothold.data} /> : null;
}
