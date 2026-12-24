/**
 * Runs the real reminder check against a scratch Postgres built from the
 * tables' own migrations. The people, cases and requests are made up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./pg-config", async original => {
  const client = { query: state.query, release: () => undefined };
  return { ...await original<object>(), create_database_pool: () => ({ ...client, connect: async () => client, on: () => undefined }) };
});

import { checkUserDeadlines } from "./deadline-scheduler";

const DAY = 24 * 60 * 60 * 1000;
const PERSON = 7;
const SOMEONE_ELSE = 8;
const database = new PGlite();

const table_from = (migration: string, table: string) => {
  const sql = readFileSync(resolve(process.cwd(), "supabase/migrations", migration), "utf8");
  return new RegExp(`create table if not exists public\\.${table} \\([\\s\\S]*?\\n\\);`).exec(sql)![0];
};
const request = (id: number, due_in_days: number, more: { user_id?: number; status?: string; received?: number } = {}) => database.query(
  `insert into foia_requests (id, case_id, user_id, missing_record_id, domain, record_type, request_fingerprint, letter_content, agency_name, foia_request_status, response_due_at, response_received_at)
   values ($1, 1, $2, 1, 'housing', 'inspection_reports', $3, 'letter', 'Made-up City Office', $4, $5, $6)`,
  [id, more.user_id ?? PERSON, `print-${id}`, more.status ?? "submitted", Math.round(Date.now() + due_in_days * DAY), more.received ?? null]);
const notices = async () => (await database.query<{ user_id: number; type: string; message: string; link_url: string; request_id: string }>(
  "select user_id, type, message, link_url, metadata ->> 'requestId' as request_id from notifications order by id")).rows;

beforeAll(async () => {
  await database.exec(`create table users (id integer primary key); insert into users values (${PERSON}), (${SOMEONE_ELSE});
    create table cases (id integer primary key, name text); insert into cases values (1, 'A made-up case');`);
  await database.exec(table_from("20260731194000_notifications_foundation.sql", "notifications"));
  await database.exec(table_from("20260809130000_case_workflow_tables_foundation.sql", "foia_requests"));
}, 60_000);
afterAll(() => database.close());
beforeEach(async () => {
  await database.exec("truncate notifications, foia_requests");
  state.query.mockReset().mockImplementation(async (asked: string | { text: string; values?: unknown[]; rowMode?: "array" }, values?: unknown[]) => {
    const { text, values: own, rowMode } = typeof asked === "string" ? { text: asked, values: undefined, rowMode: undefined } : asked;
    return database.query(text, values ?? own ?? [], rowMode ? { rowMode } : undefined);
  });
});

it("leaves one reminder for a late answer and one for an answer due soon", async () => {
  await request(11, -2.5);
  await request(12, 2.5);
  expect(await checkUserDeadlines(PERSON)).toEqual({ overdue: 1, approaching: 1, notified: 2 });
  expect(await notices()).toMatchObject([
    { user_id: PERSON, type: "foia_overdue", request_id: "11", link_url: "/foia", message: expect.stringContaining("(3 days overdue)") },
    { user_id: PERSON, type: "foia_deadline_approaching", request_id: "12", link_url: "/foia", message: expect.stringContaining("in 3 days") },
  ]);
});

it("doesn't repeat a reminder within a day, and does after one", async () => {
  await request(11, -2.5);
  await checkUserDeadlines(PERSON);
  expect(await checkUserDeadlines(PERSON)).toMatchObject({ overdue: 1, notified: 0 });
  await database.query("update notifications set created_at = created_at - $1", [DAY + 1000]);
  expect(await checkUserDeadlines(PERSON)).toMatchObject({ overdue: 1, notified: 1 });
  expect(await notices()).toHaveLength(2);
});

it("tells requests apart, so one reminder doesn't silence another", async () => {
  await request(1, -1);
  await checkUserDeadlines(PERSON);
  await request(11, -1);
  expect(await checkUserDeadlines(PERSON)).toMatchObject({ overdue: 2, notified: 1 });
  expect((await notices()).map(notice => notice.request_id)).toEqual(["1", "11"]);
});

it("reminds nobody about answered, closed, draft or distant requests, or another person's", async () => {
  await request(21, -1, { received: Date.now() });
  await request(22, -1, { status: "closed" });
  await request(23, -1, { status: "draft" });
  await request(24, 20);
  await request(25, -1, { user_id: SOMEONE_ELSE });
  await request(26, 3, { user_id: SOMEONE_ELSE });
  expect(await checkUserDeadlines(PERSON)).toEqual({ overdue: 0, approaching: 0, notified: 0 });
  expect(await notices()).toEqual([]);
});

it("isn't silenced by another person's reminder, or by the due-soon one for the same request", async () => {
  await request(11, 2.5);
  await checkUserDeadlines(PERSON);
  await database.query("update foia_requests set response_due_at = $1", [Math.round(Date.now() - DAY)]);
  expect(await checkUserDeadlines(PERSON)).toEqual({ overdue: 1, approaching: 0, notified: 1 });
  await database.query("update foia_requests set user_id = $1", [SOMEONE_ELSE]);
  expect(await checkUserDeadlines(SOMEONE_ELSE)).toMatchObject({ overdue: 1, notified: 1 });
  expect((await notices()).map(notice => [notice.user_id, notice.type])).toEqual([
    [PERSON, "foia_deadline_approaching"], [PERSON, "foia_overdue"], [SOMEONE_ELSE, "foia_overdue"],
  ]);
});
