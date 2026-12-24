import { PGlite } from "@electric-sql/pglite";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import superjson from "superjson";
import ts from "typescript";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The person, the case and the word they type are made up, in an in-memory database whose tables are wrong on purpose. */
const connection = vi.hoisted(() => ({ database: null as any, query: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => ({ query: (...args: unknown[]) => connection.query(...args) }),
  get_database_host_label: () => "made-up-errors",
}));
vi.mock("./_core/pg-pool", () => ({ pool: { query: (...args: unknown[]) => connection.query(...args) } }));

import { COOKIE_NAME } from "@shared/const";
import * as schema from "../drizzle/schema";
import { error_kind, is_outside_error, sentence_for_person, SOMETHING_WENT_WRONG } from "./_core/error-words";
import { files_a_request_reaches, unsafe_log_lines } from "./_core/log-lines";
import { keep_query_values_out_of_logs } from "./_core/log-privacy";
import { appRouter } from "./routers";

const SECRET = "marmalade";
const PRINTERS = ["log", "info", "warn", "error", "debug"] as const;
const inspect = (value: unknown) => typeof value === "string" ? value : require("node:util").inspect(value, { depth: 8 });

const database_error = () => Object.assign(new Error(`invalid input syntax for type integer: "${SECRET}"`), { name: "error", code: "22P02", severity: "ERROR", detail: SECRET });

describe("what the log is told about an error", () => {
  it.each([
    ["a database error", database_error(), /^error 22P02 at error-lines\.test\.ts:\d+:\d+$/],
    ["a failed query", new DrizzleQueryError("select 1 where a = $1", [SECRET], database_error()), /^\w+, caused by error 22P02 at /],
    ["an error of ours around it", new Error(`Could not save ${SECRET}`, { cause: database_error() }), /^Error, caused by error 22P02 at /],
    ["an error with the word in its name and code", Object.assign(new Error(SECRET), { name: `Bad ${SECRET}`, code: `no ${SECRET}` }), /^Error at /],
    ["a sentence that looks like a line of the stack", new Error(`x\n    at ${SECRET} (${SECRET}.ts:1:1)`), /^Error at error-lines\.test\.ts/],
    ["a thrown sentence", SECRET, /^not an error object \(string\)$/],
    ["a thrown record", { message: SECRET, stack: SECRET }, /^Error$|^Object$/],
    ["a name we gave it", new Error("circuit_open"), /^Error circuit_open at /],
    ["nothing", null, /^not an error object \(null\)$/],
  ])("%s", (_name, error, expected) => {
    expect(error_kind(error)).toMatch(expected);
    expect(error_kind(error)).not.toContain(SECRET);
  });

  it("stops at an error that names itself as its own cause", () => {
    const error = new Error("round and round") as Error & { cause?: unknown };
    error.cause = error;
    expect(error_kind(error)).toMatch(/^Error at /);
  });
});

describe("what a person is told about an error", () => {
  it("keeps a sentence we wrote", () => {
    expect(sentence_for_person(new Error("Case 4 not found"), "plain")).toBe("Case 4 not found");
  });
  it.each([
    ["the database's", database_error()],
    ["a failed query's", new DrizzleQueryError("select 1", [SECRET], database_error())],
    ["the network's", Object.assign(new Error(`connect ${SECRET}`), { code: "ECONNREFUSED" })],
    ["the language's", new SyntaxError(`Unexpected token in "${SECRET}"`)],
    ["one of ours that repeats the database's", new Error("Not saved", { cause: database_error() })],
    ["an empty one", new Error("")],
    ["no error at all", undefined],
  ])("doesn't pass on %s", (_name, error) => {
    expect(sentence_for_person(error, "plain")).toBe("plain");
  });
});

describe("a request that fails", () => {
  let database: PGlite;
  let server: Server;
  let base = "";
  let printed: unknown[][] = [];

  const call = async (path: string, input: unknown) => {
    const response = await fetch(`${base}/api/trpc/${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(superjson.serialize(input)),
    });
    const text = await response.text();
    return { status: response.status, text, message: (superjson.deserialize(JSON.parse(text).error ?? { json: {} }) as { message?: string }).message };
  };

  beforeAll(async () => {
    database = new PGlite();
    connection.database = drizzle(database, { schema });
    connection.query = (text: string, values: unknown[]) => database.query(text, values);
    await database.exec(`
      create table luminari_cases (id integer, user_id integer);
      insert into luminari_cases values (1, 10);
      create table luminari_case_notes (id integer, case_id integer, content integer, created_at bigint);
    `);
    const guidance = getTableConfig(schema.regulatoryGuidance);
    await database.exec(`create table ${guidance.name} (${guidance.columns.map(column =>
      `"${column.name}" ${column.name === "agency_short" ? "integer" : column.getSQLType()}`).join(", ")});`);
    const app = express();
    app.use(express.json());
    app.use("/api/trpc", createExpressMiddleware({
      router: appRouter,
      allowMethodOverride: true,
      createContext: ({ req, res }) => ({
        req, res, auth: { auth_status: "authenticated_profile_resolved" },
        user: { id: 10, role: "user", name: "Made-up person", login_method: "supabase" },
      }) as any,
    }));
    server = createServer(app).listen(0, "127.0.0.1");
    await new Promise(done => server.once("listening", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise(done => server.close(done)); await database.close(); });
  beforeEach(() => {
    printed = [];
    for (const printer of PRINTERS) vi.spyOn(console, printer).mockImplementation((...args: unknown[]) => { printed.push(args); });
  });

  it("a save: the word is in neither the log nor the answer", async () => {
    // The database does repeat the word, so this is the case that matters.
    await expect(connection.query("insert into luminari_case_notes (content) values ($1)", [SECRET])).rejects.toThrow(SECRET);
    const answer = await call("luminari.addNote", { case_id: 1, note: SECRET });
    expect(answer.status).toBe(500);
    expect(answer.message).toBe("Failed to add note");
    expect(answer.text).not.toContain(SECRET);
    const log = printed.flat().map(inspect).join("\n");
    expect(log).toMatch(/Error adding note:\n.* 22P02/);
    expect(log).not.toContain(SECRET);
  });

  it("a search: the word is in neither the log nor the answer", async () => {
    const failure = await connection.database.select().from(schema.regulatoryGuidance)
      .where(eq(schema.regulatoryGuidance.agency_short, SECRET)).catch((error: unknown) => error);
    expect(`${failure.message} ${failure.cause.message}`.match(new RegExp(SECRET, "g"))!.length).toBeGreaterThan(1);
    const answer = await call("enforcementIntel.listGuidance", { agency: SECRET });
    expect(answer.status).toBe(500);
    expect(answer.message).toBe(SOMETHING_WENT_WRONG);
    expect(answer.text).not.toContain(SECRET);
    expect(answer.text).not.toContain("regulatory_guidance");
    expect(printed.flat().map(inspect).join("\n")).not.toContain(SECRET);
  });

  it("still gives our own refusal as we wrote it", async () => {
    const answer = await call("luminari.addNote", { case_id: 999, note: SECRET });
    expect(answer.status).toBe(403);
    expect(answer.message).not.toBe(SOMETHING_WENT_WRONG);
  });
});

it("a line that does print a whole database error still loses its sentence", () => {
  const written: unknown[] = [];
  const write = (...args: unknown[]) => { written.push(...args); };
  const target = { log: write, info: write, warn: write, error: write };
  keep_query_values_out_of_logs(target as any);
  target.error("[Save]", database_error(), { inner: new Error("Not saved", { cause: database_error() }) });
  expect(written.map(inspect).join("\n")).toContain("22P02");
  expect(written.map(inspect).join("\n")).not.toContain(SECRET);
});

describe("a made-up note with a line that looks like the stack", () => {
  const NOTE = `They came on Friday.\n    at ${SECRET} house (12 Made-up Street:4:2)\nand took the ${SECRET} jar.`;
  const failure = new DrizzleQueryError("insert into notes values ($1, $2)", [NOTE, 4], database_error());

  it.each([
    ["the error itself", failure],
    ["its sentence", failure.message],
    ["its stack", failure.stack],
    ["an error of ours around it", new Error("Not saved", { cause: failure })],
    ["an error of ours that repeats it", new Error(`Not saved: ${failure.message}`)],
    ["a record that holds it", { failure }],
  ])("is left out of the log when the line prints %s", (_name, printed_value) => {
    const written: unknown[] = [];
    const write = (...args: unknown[]) => { written.push(...args); };
    const target = { log: write, info: write, warn: write, error: write };
    keep_query_values_out_of_logs(target as any);
    target.error("[Save]", printed_value);
    const log = written.map(inspect).join("\n");
    expect(log).not.toContain(SECRET);
    expect(log).not.toContain("Friday");
    if (_name !== "an error of ours around it") expect(log).toContain("insert into notes");
  });
});

describe("a made-up person signs in", () => {
  it("logs neither their name nor their sign-in id", async () => {
    const { sdk } = await import("./_core/sdk");
    const { sessionMiddleware } = await import("./_core/session-middleware");
    vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: `id-${SECRET}`, appId: "app", name: `Mx ${SECRET}` } as any);
    const written: unknown[] = [];
    for (const printer of PRINTERS) vi.spyOn(console, printer).mockImplementation((...args: unknown[]) => { written.push(...args); });
    const req = { headers: { cookie: `${COOKIE_NAME}=made-up` } } as any;
    await new Promise<void>(done => { sessionMiddleware(req, {} as any, () => done()); });
    vi.restoreAllMocks();
    expect(req.session.name).toBe(`Mx ${SECRET}`);
    expect(written.map(inspect).join("\n")).not.toContain(SECRET);
  });
});

describe("a made-up denial letter with one very long reason", () => {
  it("logs how long it is, and none of it", async () => {
    const written: unknown[] = [];
    for (const printer of PRINTERS) vi.spyOn(console, printer).mockImplementation((...args: unknown[]) => { written.push(...args); });
    const letters = await import("./cda-db");
    const { executeT4 } = await import("./cda-pipeline");
    const long_reason = `Your claim is denied under Exclusion 4(b) because of ${`the ${SECRET} jar and `.repeat(700)}nothing else`;
    vi.spyOn(letters, "getQuotes").mockResolvedValue([{ id: "q1", docId: "d1", categoryTag: "denial_reason", quoteText: long_reason }] as any);
    vi.spyOn(letters, "getDocuments").mockResolvedValue([{ id: "d1", docType: "denial" }] as any);
    vi.spyOn(letters, "getClaimLedger").mockResolvedValue(null as any);
    const saved: any[] = [];
    vi.spyOn(letters, "insertDenialReason").mockImplementation(async (row: any) => { saved.push(row); return "r1" as any; });
    vi.spyOn(letters, "insertEvidenceGap").mockResolvedValue("g1" as any);
    await executeT4("run-1");
    vi.restoreAllMocks();
    expect(saved[0].reasonTextVerbatim).toContain(SECRET);
    expect(saved[0].reasonTextVerbatim).toContain("[TRUNCATED]");
    const log = written.map(inspect).join("\n");
    expect(log).toMatch(/run run-1 is \d{5} characters long/);
    expect(log).not.toContain(SECRET);
  });
});

describe("every log line a request can reach", () => {
  const server_folder = resolve(process.cwd(), "server");

  /** Lines read by a person and found to hold no one's words. Say why when you add one. */
  const READ_AND_FINE: Record<string, string> = {
    "civic-genome-projection.ts": "pg_code: the first 32 characters of the database's own code",
    "claim-backfill.ts": "summary: counts only",
    "database-pool-lease-guard.ts": "lease_log_context: the request's method, address and id, never its body",
    "ingestion/scheduler.ts": "msg: progress of a public data set",
    "quarterly-export-cron.ts": "result: the export's number, name and size",
    "registry-compiler.ts": "filename: a registry file the compiler names itself",
  };

  it("prints no error's own words, no whole value and no field that holds a person's words", () => {
    expect(files_a_request_reaches(server_folder).length).toBeGreaterThan(400);
    const found = unsafe_log_lines(server_folder).filter(line => !(line.file in READ_AND_FINE));
    expect(found.map(line => `${line.file}:${line.line} ${line.found}`)).toEqual([]);
  }, 60_000);

  it("reaches the places people save, search, upload and delete", () => {
    const files = files_a_request_reaches(server_folder).map(file => file.slice(server_folder.length + 1));
    for (const file of ["routers.ts", "db-legacy.ts", "upload-route.ts", "hard-delete-canonical.ts", "routers/luminari-router.ts", "whole-case/route.ts", "benefits-navigator.ts"]) {
      expect(files).toContain(file);
    }
  }, 60_000);

  it.each([
    ["a whole error", "try {} catch (err) { console.error('x', err); }"],
    ["its sentence", "try {} catch (err: any) { console.error('x', err.message); }"],
    ["its sentence in a template", "try {} catch (e) { console.warn(`x ${e}`); }"],
    ["its sentence by way of a name", "try {} catch (e: any) { const reason = e?.message ?? 'x'; console.warn('x', reason); }"],
    ["an error from a promise", "save().catch(problem => console.log(problem));"],
    ["an error inside a record", "try {} catch (error) { console.error('x', { id: 1, error }); }"],
    ["a whole file row", "const row = await read(); console.log('file', row);"],
    ["the first file row", "const rows = await read(); console.log('file', rows[0]);"],
    ["a file row as text", "const row = await read(); console.log(JSON.stringify(row));"],
    ["a file row spread out", "const row = await read(); console.log({ ...row });"],
    ["a file's name", "const row = await read(); console.log(`saved ${row.filename}`);"],
    ["a piece cut from a letter", "for (const reason of reasons) { let letter = reason.text; console.warn(`too long: ${letter.slice(0, 200)}`); }"],
    ["the name in a session", "const session = await read(); console.log('ok', { name: session.name });"],
    ["the sign-in id in a session", "const session = await read(); console.log('ok', { id: session.openId });"],
    ["why a settled save failed", "for (const result of await Promise.allSettled(saves)) console.error('x', result.reason);"],
  ])("is caught when it prints %s", (_name, code) => {
    const read = (file: string) => ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    expect(unsafe_log_lines("/made-up", ["/made-up/a.ts"], read)).toHaveLength(1);
  });

  it.each([
    ["the kind of error", "try {} catch (err) { console.error('x', error_kind(err)); }"],
    ["an error's code", "try {} catch (err: any) { console.error('x', err.code); }"],
    ["how long a letter is", "for (const reason of reasons) { let letter = reason.text; console.warn(`too long: ${letter.length}`); }"],
    ["the kind of a settled failure", "for (const result of settled) console.error('x', error_kind(result.reason));"],
    ["a number and a count", "const rows = await read(); console.log(`case ${case_id}`, rows.length, { id: rows.length });"],
  ])("is left alone when it prints %s", (_name, code) => {
    const read = (file: string) => ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    expect(unsafe_log_lines("/made-up", ["/made-up/a.ts"], read)).toEqual([]);
  });
});

it("knows an error of ours from one of theirs", () => {
  expect(is_outside_error(new Error("Case not found"))).toBe(false);
  expect(is_outside_error(database_error())).toBe(true);
});
