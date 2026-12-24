import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const started = vi.hoisted(() => ({ reminders: vi.fn(), feedback: vi.fn(), healer: vi.fn(), healer_once: vi.fn(async () => []), quarterly_export: vi.fn() }));
vi.mock("../deadline-scheduler", () => ({ startDeadlineScheduler: started.reminders }));
vi.mock("../outcome-feedback-scheduler", () => ({ startOutcomeFeedbackScheduler: started.feedback }));
vi.mock("../autonomous-healer", () => ({ startHealer: started.healer, runHealerCycle: started.healer_once, stopHealer: vi.fn(), getHealerStatus: vi.fn(), getHealerLog: vi.fn() }));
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
  const { healer_once, ...timers } = started;
  for (const [name, start] of Object.entries(timers)) expect(start, name).toHaveBeenCalledTimes(1);
  expect(healer_once).not.toHaveBeenCalled();
});

const TIMERS = /\b(startDeadlineScheduler|startOutcomeFeedbackScheduler|startHealer|start_quarterly_export_timer|start_background_work_on_local_database)\b/g;

it("is the only way the development server starts a timer, and the live server starts none of them", () => {
  const development = readFileSync("server/core/index.ts", "utf8");
  expect([...new Set(development.match(TIMERS))]).toEqual(["start_background_work_on_local_database"]);
  // Any other start call added here needs the same guard first.
  expect(development.match(/^\s*(?:await |void )?(?:start|init)\w*\(/gmi)?.map(call => call.trim())).toEqual(["start_background_work_on_local_database(", "initSunamExecutor(", "startServer("]);
  expect(development).toMatch(/initSunamExecutor\(\{\s*enabled: false/);
  expect(readFileSync("server/_core/index.ts", "utf8")).not.toMatch(TIMERS);
});

it.each(["/api/healer/start", "/api/healer/runOnce"])("%s does nothing on a hosted database", async address => {
  const { registerHealerRoutes } = await import("../healer-routes");
  const app = express();
  registerHealerRoutes(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise(ready => server.once("listening", ready));
  const press = () => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${address}`, { method: "POST" }).then(({ status }) => status);
  try {
    vi.stubEnv("DATABASE_URL", "postgres://someone:secret@db.example.com:5432/postgres");
    expect(await press()).toBe(403);
    expect(started.healer).not.toHaveBeenCalled();
    expect(started.healer_once).not.toHaveBeenCalled();
    vi.stubEnv("DATABASE_URL", "postgres://someone:secret@localhost:5432/postgres");
    expect(await press()).toBe(200);
    expect(started.healer.mock.calls.length + started.healer_once.mock.calls.length).toBe(1);
  } finally {
    server.close();
  }
});
