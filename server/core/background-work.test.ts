import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const started = vi.hoisted(() => ({ reminders: vi.fn(), feedback: vi.fn(), healer: vi.fn(), quarterly_export: vi.fn() }));
vi.mock("../deadline-scheduler", () => ({ startDeadlineScheduler: started.reminders }));
vi.mock("../outcome-feedback-scheduler", () => ({ startOutcomeFeedbackScheduler: started.feedback }));
vi.mock("../autonomous-healer", () => ({ startHealer: started.healer }));
vi.mock("../quarterly-export-cron", () => ({ start_quarterly_export_timer: started.quarterly_export }));

import { start_background_work_on_local_database } from "./background-work";

beforeEach(() => { Object.values(started).forEach(start => start.mockClear()); });
afterEach(() => { vi.unstubAllEnvs(); });

it.each([
  ["a hosted database", "postgres://someone:secret@db.example.com:5432/postgres"],
  ["a private network", "postgres://someone:secret@10.0.0.5/postgres"],
  ["a name that only begins like a local one", "postgres://someone:secret@localhost.example.com/postgres"],
  ["a local address whose options name another host", "postgres://someone:secret@localhost:5432/postgres?host=db.example.com"],
  ["an address it can't read", "not an address"],
  ["no address", ""],
])("starts nothing on %s", (_name, address) => {
  vi.stubEnv("DATABASE_URL", address);
  expect(start_background_work_on_local_database()).toBe(false);
  for (const [name, start] of Object.entries(started)) expect(start, name).not.toHaveBeenCalled();
});

it.each(["localhost", "127.0.0.1", "[::1]"])("starts each timer once on %s", host => {
  vi.stubEnv("DATABASE_URL", `postgres://someone:secret@${host}:5432/postgres`);
  expect(start_background_work_on_local_database()).toBe(true);
  for (const [name, start] of Object.entries(started)) expect(start, name).toHaveBeenCalledTimes(1);
});

const TIMERS = /\b(startDeadlineScheduler|startOutcomeFeedbackScheduler|startHealer|start_quarterly_export_timer|start_background_work_on_local_database)\b/g;

it("is the only way the development server starts a timer, and the live server starts none of them", () => {
  const development = readFileSync("server/core/index.ts", "utf8");
  expect([...new Set(development.match(TIMERS))]).toEqual(["start_background_work_on_local_database"]);
  // Any other start call added here needs the same guard first.
  expect(development.match(/^\s*(?:await )?(?:start|init)\w*\(/gmi)?.map(call => call.trim())).toEqual(["start_background_work_on_local_database(", "initSunamExecutor(", "startServer("]);
  expect(development).toMatch(/initSunamExecutor\(\{\s*enabled: false/);
  expect(readFileSync("server/_core/index.ts", "utf8")).not.toMatch(TIMERS);
});
