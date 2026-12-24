import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ selectDistinct: vi.fn(() => ({ from: () => ({ where: async () => [] }) })) }));
vi.mock("./db", () => ({ db: database }));

import { getSchedulerStatus, start_deadline_scheduler_on_local_database, stopDeadlineScheduler } from "./deadline-scheduler";

beforeEach(() => { database.selectDistinct.mockClear(); });
afterEach(() => { stopDeadlineScheduler(); vi.unstubAllEnvs(); });

it.each([
  ["a hosted database", "postgres://someone:secret@db.example.com:5432/postgres"],
  ["a private network", "postgres://someone:secret@10.0.0.5/postgres"],
  ["a name that only begins like a local one", "postgres://someone:secret@localhost.example.com/postgres"],
  ["a local address whose options name another host", "postgres://someone:secret@localhost:5432/postgres?host=db.example.com"],
  ["an address it can't read", "not an address"],
  ["no address", ""],
])("never starts on %s", (_name, address) => {
  vi.stubEnv("DATABASE_URL", address);
  expect(start_deadline_scheduler_on_local_database()).toBe(false);
  expect(getSchedulerStatus().running).toBe(false);
  expect(database.selectDistinct).not.toHaveBeenCalled();
});

it.each(["localhost", "127.0.0.1", "[::1]"])("starts on %s", host => {
  vi.stubEnv("DATABASE_URL", `postgres://someone:secret@${host}:5432/postgres`);
  expect(start_deadline_scheduler_on_local_database()).toBe(true);
  expect(getSchedulerStatus().running).toBe(true);
  expect(database.selectDistinct).toHaveBeenCalledTimes(1);
});

it("is the only way the development server starts it, and the live server doesn't", () => {
  expect(readFileSync("server/core/index.ts", "utf8")).not.toMatch(/\bstartDeadlineScheduler\b/);
  expect(readFileSync("server/_core/index.ts", "utf8")).not.toMatch(/deadline_scheduler|DeadlineScheduler/);
});
