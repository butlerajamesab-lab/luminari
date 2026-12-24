import { startHealer } from "../autonomous-healer";
import { startDeadlineScheduler } from "../deadline-scheduler";
import { startOutcomeFeedbackScheduler } from "../outcome-feedback-scheduler";
import { database_is_local } from "../pg-config";
import { start_quarterly_export_timer } from "../quarterly-export-cron";

/**
 * The timers the development server starts by itself. Each one writes, and
 * three of them run at once: reminders for real people, strategy results, table
 * repairs and the quarterly export. So they start on a local database only.
 * The live server doesn't start any of them.
 */
export function start_background_work_on_local_database(): boolean {
  if (!database_is_local()) {
    console.warn("[Startup] No background work started: the database isn't a local one.");
    return false;
  }
  startDeadlineScheduler();
  startOutcomeFeedbackScheduler();
  startHealer();
  start_quarterly_export_timer();
  return true;
}
