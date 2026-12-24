import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ selectDistinct: vi.fn(() => ({ from: () => ({ where: async () => [] }) })) }));
vi.mock("./db", () => ({ db: database }));

import { getSchedulerStatus, start_deadline_scheduler_on_local_database, stopDeadlineScheduler } from "./deadline-scheduler";

beforeEach(() => { database.selectDistinct.mockClear(); });
afterEach(() => { stopDeadlineScheduler(); vi.unstubAllEnvs(); });

it.each(["db.example.supabase.co", "10.0.0.5", "localhost.example.com", "unconfigured", "invalid-url"])("never starts on %s", host => {
  expect(start_deadline_scheduler_on_local_database(host)).toBe(false);
  expect(getSchedulerStatus().running).toBe(false);
  expect(database.selectDistinct).not.toHaveBeenCalled();
});

it.each(["localhost", "127.0.0.1", "[::1]"])("starts on %s", host => {
  expect(start_deadline_scheduler_on_local_database(host)).toBe(true);
  expect(getSchedulerStatus().running).toBe(true);
  expect(database.selectDistinct).toHaveBeenCalledTimes(1);
});

it("reads the configured database's own host", () => {
  vi.stubEnv("DATABASE_URL", "postgres://someone:secret@db.example.com:5432/postgres?application_name=localhost");
  expect(start_deadline_scheduler_on_local_database()).toBe(false);
  vi.stubEnv("DATABASE_URL", "postgres://someone:secret@localhost:5432/postgres");
  expect(start_deadline_scheduler_on_local_database()).toBe(true);
});

it("is the only way the development server starts it, and the live server doesn't", () => {
  expect(readFileSync("server/core/index.ts", "utf8")).not.toMatch(/\bstartDeadlineScheduler\b/);
  expect(readFileSync("server/_core/index.ts", "utf8")).not.toMatch(/deadline_scheduler|DeadlineScheduler/);
});
