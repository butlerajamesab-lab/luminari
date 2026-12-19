import { describe, expect, it } from "vitest";
import {
  LEGACY_EXPORT_CREATED_BY,
  MANUAL_EXPORT_CREATED_BY,
  SCHEDULED_EXPORT_CREATED_BY,
  decide_scheduled_run,
  describe_schedule_health,
  next_quarter_start,
} from "./quarterly-export-schedule";

// Real rows from the live export_spine_runs table (Lighthouse), read 2026-12-19.
const RUN_80_COMPLETED_AT = 1795588667836; // id 80, full, completed, 2026-11-25T06:37:47Z
const RUN_78_FAILED_AT = 1795580214333; // id 78, full, failed, 2026-11-25T04:16:54Z
const RUN_75_COMPLETED_AT = 1776065352871; // id 75, full, completed, 2026-04-13T07:29:12Z
// First run of the Render cron job, started by hand to test it (read 2026-12-19).
const RUN_81_SCHEDULED_AT = 1797715008795; // id 81, quarterly-scheduled-export, completed, 2026-12-19T21:16:48Z

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("next_quarter_start", () => {
  it("moves from late November to January 1 of the next year", () => {
    expect(next_quarter_start(RUN_80_COMPLETED_AT)).toBe(Date.UTC(2027, 0, 1));
  });
  it("moves from mid April to July 1", () => {
    expect(next_quarter_start(RUN_75_COMPLETED_AT)).toBe(Date.UTC(2026, 6, 1));
  });
  it("is strictly after a run that starts exactly at a quarter boundary", () => {
    expect(next_quarter_start(Date.UTC(2027, 0, 1))).toBe(Date.UTC(2027, 3, 1));
  });
});

describe("decide_scheduled_run", () => {
  it("skips when a scheduled run completed less than 7 days ago", () => {
    expect(decide_scheduled_run(RUN_80_COMPLETED_AT, null, RUN_80_COMPLETED_AT + 3 * DAY))
      .toEqual({ run: false, reason: "completed_recently" });
  });
  it("still runs on Jan 1 after the Dec 19 test run", () => {
    expect(decide_scheduled_run(RUN_81_SCHEDULED_AT, null, Date.UTC(2027, 0, 1))).toEqual({ run: true });
  });
  it("runs on the next quarter boundary after the last completed run", () => {
    expect(decide_scheduled_run(RUN_80_COMPLETED_AT, null, Date.UTC(2027, 0, 1))).toEqual({ run: true });
  });
  it("runs when no scheduled run has ever completed", () => {
    expect(decide_scheduled_run(null, null, Date.UTC(2027, 0, 1))).toEqual({ run: true });
  });
  it("skips while a scheduled run started under 2 hours ago is still running", () => {
    expect(decide_scheduled_run(null, Date.UTC(2027, 0, 1), Date.UTC(2027, 0, 1) + HOUR))
      .toEqual({ run: false, reason: "already_running" });
  });
  it("does not let an abandoned running row block the schedule", () => {
    // Five Apr 13 runs sat in "running" until Nov 24; a row like that must not block.
    expect(decide_scheduled_run(null, RUN_75_COMPLETED_AT, Date.UTC(2026, 6, 1))).toEqual({ run: true });
  });
});

describe("describe_schedule_health", () => {
  it("claims no schedule when the table has no scheduled run", () => {
    expect(describe_schedule_health(null, Date.UTC(2026, 11, 19)).state).toBe("no_scheduled_run");
  });
  it("is on schedule within one quarter of a completed scheduled run", () => {
    const health = describe_schedule_health(
      { status: "completed", created_at: RUN_80_COMPLETED_AT },
      Date.UTC(2027, 0, 1),
    );
    expect(health.state).toBe("on_schedule");
    expect(health.label).toContain("November 25, 2026");
  });
  it("is overdue more than 95 days after the last scheduled run", () => {
    expect(describe_schedule_health(
      { status: "completed", created_at: RUN_80_COMPLETED_AT },
      RUN_80_COMPLETED_AT + 96 * DAY,
    ).state).toBe("overdue");
  });
  it("reports a failed last scheduled run", () => {
    expect(describe_schedule_health(
      { status: "failed", created_at: RUN_78_FAILED_AT },
      RUN_78_FAILED_AT + DAY,
    ).state).toBe("last_failed");
  });
});

describe("run labels", () => {
  it("keeps scheduled, manual and legacy runs apart", () => {
    // Rows 73-75 (Apr 13) and 80 (Nov 25) carry the legacy label but none
    // started at a quarter boundary, so the schedule must not read them as its own runs.
    const labels = new Set([SCHEDULED_EXPORT_CREATED_BY, MANUAL_EXPORT_CREATED_BY, LEGACY_EXPORT_CREATED_BY]);
    expect(labels.size).toBe(3);
  });
});
