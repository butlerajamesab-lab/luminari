/**
 * Quarterly Full Spine Export: schedule rules, kept free of database and
 * network imports so they can be tested on their own.
 *
 * The scheduled run happens in its own Render cron job
 * (scripts/quarterly-spine-export.ts), not inside the web service: the
 * production web service never starts background work (see
 * server/runtime-role.ts), so an in-process node-cron timer there never fires.
 */

/** created_by label for runs started by the schedule (Render cron job or the dev timer). */
export const SCHEDULED_EXPORT_CREATED_BY = "quarterly-scheduled-export";

/** created_by label for runs started by the "Run Now" button. */
export const MANUAL_EXPORT_CREATED_BY = "manual-trigger";

/**
 * Older label. Before Dec 19 2026 both the button and the (never firing)
 * in-process timer wrote it, so a row with this label is not evidence that
 * the schedule ran.
 */
export const LEGACY_EXPORT_CREATED_BY = "quarterly-auto-export";

/** Render cron schedule: 00:00 UTC on Jan 1, Apr 1, Jul 1 and Oct 1. */
export const QUARTERLY_EXPORT_CRON = "0 0 1 */3 *";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A scheduled run is skipped if a scheduled run completed less than 7 days
 * ago. This only stops repeat runs close together (a second Trigger Run press);
 * runs started at the same moment are stopped by the claim lock. Kept short so
 * a test run in mid-quarter (run 81, Dec 19 2026) does not swallow the next
 * quarter-date backup.
 */
export const MIN_SCHEDULED_INTERVAL_MS = 7 * DAY_MS;

/** A scheduled run still marked running after 2 hours is treated as abandoned. */
export const STALE_RUNNING_MS = 2 * 60 * 60 * 1000;

/** One quarter (at most 92 days) plus 3 days' grace. */
export const OVERDUE_AFTER_MS = 95 * DAY_MS;

export type ExportRunStatus = "pending" | "running" | "completed" | "failed";

export interface ScheduledRunRecord {
  status: ExportRunStatus;
  created_at: number;
}

/** 00:00 UTC on the next Jan 1, Apr 1, Jul 1 or Oct 1 strictly after `now`. */
export function next_quarter_start(now: number): number {
  const d = new Date(now);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  let next_month = Math.floor(month / 3) * 3 + 3;
  let next_year = year;
  if (next_month >= 12) {
    next_month -= 12;
    next_year += 1;
  }
  return Date.UTC(next_year, next_month, 1, 0, 0, 0, 0);
}

export type ScheduledRunDecision =
  | { run: true }
  | { run: false; reason: "completed_recently" | "already_running" };

/**
 * Decide whether a scheduled run should start now, from the newest completed
 * scheduled run and the newest scheduled run still marked running.
 */
export function decide_scheduled_run(
  last_completed_at: number | null,
  running_started_at: number | null,
  now: number,
): ScheduledRunDecision {
  if (running_started_at !== null && now - running_started_at < STALE_RUNNING_MS) {
    return { run: false, reason: "already_running" };
  }
  if (last_completed_at !== null && now - last_completed_at < MIN_SCHEDULED_INTERVAL_MS) {
    return { run: false, reason: "completed_recently" };
  }
  return { run: true };
}

export type ScheduleHealthState =
  | "running"
  | "on_schedule"
  | "last_failed"
  | "overdue"
  | "no_scheduled_run";

export interface ScheduleHealth {
  state: ScheduleHealthState;
  label: string;
}

function format_day(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * What the Sovereign Control card says about the schedule. It reports only
 * what the export runs table recorded: the web service cannot see whether the
 * Render cron job exists, so it never claims a schedule it has no record of.
 */
export function describe_schedule_health(
  last_scheduled: ScheduledRunRecord | null,
  now: number,
): ScheduleHealth {
  if (!last_scheduled) {
    return { state: "no_scheduled_run", label: "No scheduled backup recorded yet" };
  }
  const day = format_day(last_scheduled.created_at);
  if (last_scheduled.status === "running" && now - last_scheduled.created_at < STALE_RUNNING_MS) {
    return { state: "running", label: "Scheduled backup running now" };
  }
  if (last_scheduled.status === "failed") {
    return { state: "last_failed", label: `Last scheduled backup failed (${day})` };
  }
  if (last_scheduled.status === "completed" && now - last_scheduled.created_at <= OVERDUE_AFTER_MS) {
    return { state: "on_schedule", label: `On schedule: last backup ${day}` };
  }
  return { state: "overdue", label: `Overdue: last scheduled backup ${day}` };
}

export function format_expected_next_run(now: number): string {
  return format_day(next_quarter_start(now));
}
