/**
 * Quarterly Spine Export
 *
 * A Full Spine Export every quarter (00:00 UTC on Jan 1, Apr 1, Jul 1, Oct 1).
 * The bundle goes to the private export bucket; the run is recorded in
 * export_spine_runs.
 *
 * Where the schedule lives: its own Render cron job runs
 * scripts/quarterly-spine-export.ts, which calls run_scheduled_quarterly_export()
 * once and exits. The production web service never starts background work
 * (server/runtime-role.ts), so the in-process timer below only runs in the
 * local dev entry (server/core/index.ts).
 *
 * Safety: a scheduled run is skipped if a scheduled run completed in the last
 * 7 days, or one started in the last 2 hours is still running. Both checks
 * read export_spine_runs, and they run in one transaction with the insert of
 * the new "running" row, under a database lock that every process shares. So
 * two runs that start together (the Render job and a dev timer, or a retry)
 * cannot both pass: the second waits for the lock, then sees the first run's
 * row and skips.
 *
 * Owner notification is best effort: when the notification service is not
 * configured the export result stands and the reason is logged. A failed
 * scheduled run makes the cron script exit non-zero, so Render reports it.
 */

import * as cron from "node-cron";
import {
  create_export_run,
  execute_export_run,
  type ClaimedExportRun,
} from "./engines/export-spine-engine";
import { notifyOwner } from "./_core/notification";
import { db } from "./db";
import { exportSpineRuns } from "../drizzle/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  MANUAL_EXPORT_CREATED_BY,
  QUARTERLY_EXPORT_CRON,
  SCHEDULED_EXPORT_CREATED_BY,
  decide_scheduled_run,
  describe_schedule_health,
  format_expected_next_run,
  type ScheduledRunRecord,
} from "./quarterly-export-schedule";

/**
 * Name of the transaction lock that serializes scheduled-run claims across
 * processes. The live database also has a public.pg_advisory_xact_lock
 * (integer, bigint) overload, so the call names pg_catalog explicitly.
 */
export const SCHEDULED_EXPORT_LOCK_NAME = "lighthouse:quarterly-scheduled-export";

// ─── State (in-process timer and button runs only) ───────────────────────────

let cron_task: cron.ScheduledTask | null = null;
let is_running = false;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Start the in-process quarterly timer (local dev entry only; production uses
 * the Render cron job).
 */
export function start_quarterly_export_timer() {
  if (cron_task) {
    console.log("[Quarterly Export] Timer already registered, skipping");
    return;
  }
  cron_task = cron.schedule(QUARTERLY_EXPORT_CRON, () => {
    run_scheduled_quarterly_export()
      .then(result => console.log("[Quarterly Export] Timer run:", JSON.stringify(result)))
      .catch(err => console.error("[Quarterly Export] Timer run failed:", err));
  }, {
    timezone: "UTC",
  });
  console.log(`[Quarterly Export] In-process timer registered — next run ${format_expected_next_run(Date.now())}`);
}

/**
 * Stop the in-process timer.
 */
export function stop_quarterly_export_timer() {
  if (cron_task) {
    cron_task.stop();
    cron_task = null;
    console.log("[Quarterly Export] Timer stopped");
  }
}

/**
 * "Run Now" from Sovereign Control. Recorded as a manual run, so it never
 * counts as evidence that the schedule ran.
 */
export async function trigger_manual_quarterly_export(): Promise<{ success: boolean; bundle_name?: string; error?: string }> {
  if (is_running) {
    return { success: false, error: "Export already in progress" };
  }
  is_running = true;
  try {
    const run = await create_export_run("full", MANUAL_EXPORT_CREATED_BY);
    const { bundle_name } = await run_export_and_notify(run, "Manual");
    return { success: true, bundle_name };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    is_running = false;
  }
}

export type ScheduledExportResult =
  | { outcome: "completed"; run_id: number; bundle_name: string; bundle_size: string | null }
  | { outcome: "skipped"; reason: "completed_recently" | "already_running"; last_run_id: number | null };

/**
 * One scheduled run, guarded by the export runs table. Throws if the export
 * fails (the run row is marked failed by execute_export_run first).
 */
export async function run_scheduled_quarterly_export(now: number = Date.now()): Promise<ScheduledExportResult> {
  const claim = await claim_scheduled_export_run(now);
  if (claim.outcome === "skipped") {
    return claim;
  }
  const { run_id, bundle_name, bundle_size } = await run_export_and_notify(claim.run, "Scheduled");
  return { outcome: "completed", run_id, bundle_name, bundle_size };
}

type ScheduledClaim =
  | { outcome: "claimed"; run: ClaimedExportRun }
  | Extract<ScheduledExportResult, { outcome: "skipped" }>;

/**
 * Check the guards and write the new "running" row in one transaction, under
 * a lock shared by every process. The lock is released at commit, after the
 * row is visible, so a second claimer always sees it.
 */
export async function claim_scheduled_export_run(now: number = Date.now()): Promise<ScheduledClaim> {
  return db.transaction(async (tx: any) => {
    await tx.execute(
      sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${SCHEDULED_EXPORT_LOCK_NAME}, 0))`,
    );

    const [last_completed] = await tx
      .select({ id: exportSpineRuns.id, created_at: exportSpineRuns.createdAt })
      .from(exportSpineRuns)
      .where(and(
        eq(exportSpineRuns.createdBy, SCHEDULED_EXPORT_CREATED_BY),
        eq(exportSpineRuns.status, "completed"),
      ))
      .orderBy(desc(exportSpineRuns.createdAt))
      .limit(1);

    const [last_running] = await tx
      .select({ id: exportSpineRuns.id, created_at: exportSpineRuns.createdAt })
      .from(exportSpineRuns)
      .where(and(
        eq(exportSpineRuns.createdBy, SCHEDULED_EXPORT_CREATED_BY),
        eq(exportSpineRuns.status, "running"),
      ))
      .orderBy(desc(exportSpineRuns.createdAt))
      .limit(1);

    const decision = decide_scheduled_run(
      last_completed ? Number(last_completed.created_at) : null,
      last_running ? Number(last_running.created_at) : null,
      now,
    );
    if (!decision.run) {
      const last_run_id = decision.reason === "already_running"
        ? last_running?.id ?? null
        : last_completed?.id ?? null;
      return { outcome: "skipped" as const, reason: decision.reason, last_run_id };
    }

    const run = await create_export_run("full", SCHEDULED_EXPORT_CREATED_BY, tx);
    return { outcome: "claimed" as const, run };
  });
}

/**
 * Status for the Sovereign Control card, read from export_spine_runs.
 */
export async function get_quarterly_export_status() {
  const recent_runs = await db
    .select({
      id: exportSpineRuns.id,
      export_type: exportSpineRuns.exportType,
      bundle_name: exportSpineRuns.bundleName,
      status: exportSpineRuns.status,
      created_at: exportSpineRuns.createdAt,
      completed_at: exportSpineRuns.completedAt,
      file_url: exportSpineRuns.fileUrl,
      file_path: exportSpineRuns.filePath,
      bundle_size: exportSpineRuns.bundleSize,
      created_by: exportSpineRuns.createdBy,
      error_message: exportSpineRuns.errorMessage,
    })
    .from(exportSpineRuns)
    .orderBy(desc(exportSpineRuns.createdAt))
    .limit(10);

  const [last_scheduled] = await db
    .select({
      id: exportSpineRuns.id,
      status: exportSpineRuns.status,
      created_at: exportSpineRuns.createdAt,
      completed_at: exportSpineRuns.completedAt,
      bundle_name: exportSpineRuns.bundleName,
    })
    .from(exportSpineRuns)
    .where(eq(exportSpineRuns.createdBy, SCHEDULED_EXPORT_CREATED_BY))
    .orderBy(desc(exportSpineRuns.createdAt))
    .limit(1);

  const now = Date.now();
  const last_scheduled_record: ScheduledRunRecord | null = last_scheduled
    ? { status: last_scheduled.status, created_at: Number(last_scheduled.created_at) }
    : null;
  const health = describe_schedule_health(last_scheduled_record, now);

  return {
    schedule_label: "Render cron job, 00:00 UTC on Jan 1, Apr 1, Jul 1 and Oct 1",
    cron: QUARTERLY_EXPORT_CRON,
    health,
    expected_next_run: format_expected_next_run(now),
    last_scheduled_run: last_scheduled ?? null,
    is_currently_running: is_running || health.state === "running",
    interval_days: 90,
    recent_runs: recent_runs.slice(0, 5),
  };
}

// ─── Core runner ──────────────────────────────────────────────────────────────

async function run_export_and_notify(
  run: ClaimedExportRun,
  kind: "Scheduled" | "Manual",
): Promise<{ run_id: number; bundle_name: string; bundle_size: string | null }> {
  const start_time = Date.now();
  console.log(`[Quarterly Export] ${kind} Full Spine Export starting (run ${run.run_id})`);
  try {
    const { runId: run_id, bundleName: bundle_name } = await execute_export_run(run);
    const duration_sec = Math.round((Date.now() - start_time) / 1000);
    const [completed_run] = await db
      .select({ bundle_size: exportSpineRuns.bundleSize })
      .from(exportSpineRuns)
      .where(eq(exportSpineRuns.id, run_id))
      .limit(1);
    const bundle_size = completed_run?.bundle_size != null ? String(completed_run.bundle_size) : null;
    const size_mb = bundle_size ? (Number(bundle_size) / (1024 * 1024)).toFixed(1) : "unknown";
    console.log(`[Quarterly Export] ${kind} export complete — run ${run_id}, bundle ${bundle_name}, ${size_mb} MB, ${duration_sec}s`);
    await notify_owner_best_effort(
      `Quarterly Spine Export complete (${kind.toLowerCase()})`,
      [
        `Bundle: ${bundle_name}`,
        `Run: ${run_id}`,
        `Size: ${size_mb} MB`,
        `Duration: ${duration_sec} seconds`,
        `Completed: ${new Date().toISOString()}`,
        `Next scheduled export: ${format_expected_next_run(Date.now())}`,
      ].join("\n"),
    );
    return { run_id, bundle_name, bundle_size };
  } catch (error) {
    const err_msg = error instanceof Error ? error.message : String(error);
    console.error(`[Quarterly Export] ${kind} export FAILED:`, err_msg);
    await notify_owner_best_effort(
      `Quarterly Spine Export failed (${kind.toLowerCase()})`,
      [
        "The export failed. See Lighthouse.",
        `Time: ${new Date().toISOString()}`,
        "Run a Full Export from Sovereign Control → Export Spine to make sure a current backup exists.",
      ].join("\n"),
    );
    throw error;
  }
}

async function notify_owner_best_effort(title: string, content: string): Promise<void> {
  try {
    await notifyOwner({ title, content });
  } catch (error) {
    console.warn(
      "[Quarterly Export] Owner notification not sent:",
      error instanceof Error ? error.message : String(error),
    );
  }
}
