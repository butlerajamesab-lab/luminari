import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import express from "express";
import JSZip from "jszip";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Two made-up cases in an in-memory database, asked for through the real route and opened as a real zip. */
const made_up = vi.hoisted(() => ({ query: null as any, user: 7, files_at: "", log_audit: vi.fn(), worked_out: null as any }));
vi.mock("../_core/sdk", () => ({ sdk: { authenticateRequest: async () => { if (!made_up.user) throw new Error("signed out"); return { id: made_up.user }; } } }));
vi.mock("../storage", () => ({ storageGet: async (key: string) => ({ key, url: `${made_up.files_at}/${encodeURIComponent(key)}` }) }));
vi.mock("../export-current", () => ({ loadCurrentCaseExportData: async () => { if (!made_up.worked_out) throw new Error("no projection"); return made_up.worked_out; } }));
vi.mock("../db", () => ({
  getPool: () => ({ connect: async () => ({ query: made_up.query, release: () => undefined }) }),
  getCase: async (id: number, user_id: number) => (await made_up.query("select * from cases where id = $1 and user_id = $2", [id, user_id])).rows[0] ?? null,
  logAudit: made_up.log_audit,
}));

import * as schema from "../../drizzle/schema";
import * as cda_schema from "../../drizzle/cda-schema";
import { read_whole_case, WHOLE_CASE_NOT_FINISHED } from "../../client/src/lib/whole-case";
import { name_in_folder, register_whole_case_download } from "./route";
import { without_addresses } from "./gather";
import { CASE_COLUMN, FILES_TABLE, IN_THE_DOWNLOAD, LEFT_OUT } from "./tables";

const MINE = { id: 1, uuid: "11111111-1111-4111-8111-111111111111", intake: "aaaaaaaa-1111-4111-8111-111111111111", word: "mine" };
const OTHER = { id: 2, uuid: "22222222-2222-4222-8222-222222222222", intake: "aaaaaaaa-2222-4222-8222-222222222222", word: "someone_elses" };
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const PHOTO = Buffer.from([0xff, 0xd8, 0, 1, 2, 3, 250, 251]);
const LETTER = Buffer.from("A made-up letter");
const LARGE = Buffer.alloc(3_000_000, "large made-up file ");
const FILES: Record<string, Buffer> = {
  "supabase://made-up/photo": PHOTO, "supabase://made-up/letter": LETTER, "supabase://made-up/large": LARGE,
  "supabase://made-up/changed": Buffer.from("not what was uploaded"), "supabase://made-up/intake-only": Buffer.from("came by the intake"),
  "supabase://made-up/other": Buffer.from("someone_elses file"),
};

const database = new PGlite();
const servers: http.Server[] = [];
let site = "";
let stall: ((response: http.ServerResponse) => void) | null = null;
const listen = (handler: http.RequestListener) => new Promise<string>(resolve => {
  const server = http.createServer(handler).listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  servers.push(server);
});
const key_of = (which: typeof MINE, key: string) => (key === "uuid" ? which.uuid : key === "intake" ? which.intake : String(which.id));

beforeAll(async () => {
  made_up.query = (text: string, values?: unknown[]) => database.query(text, values as any[]);
  made_up.files_at = await listen((request, response) => {
    const bytes = FILES[decodeURIComponent(request.url!.slice(1))];
    if (bytes === LARGE && stall) return stall(response);
    response.writeHead(bytes ? 200 : 404).end(bytes);
  });
  const app = express().use(express.json());
  register_whole_case_download(app);
  site = await listen(app);

  await database.exec(`
    create table case_identity_bridge (case_uuid uuid, legacy_case_id int);
    create table case_intake_links (intake_session_id uuid, case_uuid uuid);
    insert into case_identity_bridge values ('${MINE.uuid}', 1), ('${OTHER.uuid}', 2);
    insert into case_intake_links values ('${MINE.intake}', '${MINE.uuid}'), ('${OTHER.intake}', '${OTHER.uuid}');
    create table documents (id serial primary key, case_id int, filename text, file_size int, sha256_hash text, text_content text, s3_key text, s3_url text, storage_path text);
    create table engine_runs (id serial primary key, case_id int, error_message text);
    insert into engine_runs (case_id, error_message) values (1, 'mine_run_record');`);
  // One row of everything on the list, for each case, with a word of its own.
  const TYPES = { number: "int", text: "text", uuid: "uuid", intake: "uuid" } as const;
  for (const { table, column, key, through, show, only, order } of IN_THE_DOWNLOAD) {
    const own = through ? through.own_column : column;
    const texts = [...new Set([...show, ...(only ?? []), ...order.split(/, ?/)])].filter(name => name !== own && name !== "id");
    if (table === "intake_artifacts") texts.push("byte_size", "sha256", "storage_bucket", "storage_object_path", "metadata");
    if (table === "share_links") texts.push("token");
    if (table === "cases") texts.push("user_id int");
    await database.exec(`create table ${table} (${own === "id" ? "id int" : `id serial, ${own} ${through ? "int" : TYPES[key]}`}${texts.map(name => `, ${name.includes(" ") ? name : `${name} text`}`).join("")})`);
    for (const which of [MINE, OTHER]) {
      const values = texts.map(name => name.includes("user_id") ? (which === MINE ? "7" : "8") : `'${/(?:_at|_date|_from|^as_of|order)$/.test(name) ? "1798135432018" : `${which.word} ${table} ${name}`}'`);
      const key_value = through ? String(which.id) : key_of(which, key);
      await database.exec(`insert into ${table} (${[own, ...texts.map(name => name.split(" ")[0])].join(", ")}) values ('${key_value}'${values.map(value => `, ${value}`).join("")})`);
    }
  }
}, 120_000);
afterAll(async () => { servers.forEach(server => { server.closeAllConnections(); server.close(); }); await database.close(); });
beforeEach(async () => {
  made_up.user = 7;
  stall = null;
  made_up.log_audit.mockReset().mockResolvedValue("hash");
  made_up.worked_out = { entities: [{ id: 5, name: "mine worked-out person" }, { id: 6, name: "Made-up office" }], relationships: [{ sourceEntityId: 5, targetEntityId: 6, relationshipType: "wrote to" }], chronology: [], source_key: "x" };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await database.exec("truncate documents restart identity; delete from intake_artifacts where artifact_type in ('source_document', 'intake_layer_output')");
  await add_file("photo.jpg", PHOTO, "supabase://made-up/photo");
  await database.query("insert into documents (case_id, filename, sha256_hash, s3_key) values (2, 'someone_elses.txt', '', 'supabase://made-up/other')");
  await add_file("letter.txt", LETTER, "supabase://made-up/letter");
});

const add_file = (name: string, bytes: Buffer, key: string, text: string | null = null) => database.query(
  "insert into documents (case_id, filename, file_size, sha256_hash, text_content, s3_key, s3_url, storage_path) values (1, $1, $2, $3, $4, $5, 'https://storage.example.test/x', 'made-up/path')",
  [name, bytes.length, sha256(bytes), text, key]);
const ask = (body: unknown = { case_id: 1 }) => fetch(`${site}/api/export/whole-case`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function download() {
  const response = await ask();
  expect(response.status).toBe(200);
  const bytes = Buffer.from(await response.arrayBuffer());
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const read = (name: string) => zip.file(name)!.async("string");
  return { response, bytes, zip, page: await read("Open this first.html"), data: JSON.parse(await read("Your case.json")), list: await read("List of everything.csv") };
}

/**
 * Named in the code, but not tables of the live database on December 24, 2026.
 * If one is ever made there, the download says it doesn't cover it until it is on a list.
 * "entities" is a view: its people and organizations come with what the intake worked out.
 */
const NOT_LIVE_TABLES = [
  "attorney_case_match", "attorney_outcomes", "case_pattern_links", "case_share_permissions", "case_signals", "detected_signals", "entities",
  "foia_tracker_requests", "generated_remedy_docs", "intervention_submissions", "remedy_outcome_tracking", "settlement_calculations",
  "shareable_case_links", "v_lighthouse_atlas_chain_display",
];

describe("the lists", () => {
  it("name every table that holds something of a case, once", () => {
    const known = [FILES_TABLE, ...IN_THE_DOWNLOAD.map(source => source.table), ...Object.keys(LEFT_OUT)];
    expect(known.filter((table, at) => known.indexOf(table) !== at)).toEqual([]);
    const with_a_case = [...Object.values(schema), ...Object.values(cda_schema)]
      .filter((value): value is PgTable => value instanceof PgTable).map(getTableConfig)
      .filter(table => table.columns.some(column => CASE_COLUMN.test(column.name))).map(table => table.name);
    expect(with_a_case.length).toBeGreaterThan(20);
    expect([...new Set(with_a_case)].filter(table => !known.includes(table)).sort()).toEqual(NOT_LIVE_TABLES);
  });
});

describe("the whole case", () => {
  it("has every record and every original, byte for byte", async () => {
    const { response, zip, page, data, list } = await download();
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="my-files-\d{4}-\d\d-\d\d\.zip"$/);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await zip.file("Your files/photo.jpg")!.async("nodebuffer")).toEqual(PHOTO);
    expect(await zip.file("Your files/letter.txt")!.async("nodebuffer")).toEqual(LETTER);
    for (const { table, show, title } of IN_THE_DOWNLOAD) {
      expect(data.records[table], table).toHaveLength(1);
      if (table !== "cases" && show.length) expect(page, table).toContain(`${title.replace(/'/g, "&#39;")} (1)`);
    }
    expect(data.result).toEqual({ files_in_case: 2, files_included: 2, problems: [] });
    expect(page).not.toContain("Something isn't here");
    expect(page).toContain("mine chat_messages content");
    expect(page).toContain("mine worked-out person");
    expect(list).toContain(sha256(PHOTO));
    expect(await read_whole_case(await (await ask()).arrayBuffer())).toEqual(data.result);
  });

  it("has nothing from another case, and no code or storage address", async () => {
    const { zip } = await download();
    let everything = "";
    for (const file of Object.values(zip.files)) everything += `${file.name}\n${await file.async("string")}\n`;
    for (const kept_back of ["someone_elses", "mine share_links token", "supabase://", "storage.example.test", "made-up/path", "mine intake_artifacts storage_object_path", "mine_run_record", MINE.uuid.replace("1111-4", "x")]) {
      expect(everything, kept_back).not.toContain(kept_back);
    }
  });

  it("opens with no scripts and nothing fetched, and shows typed marks as text", async () => {
    await database.query("update chat_messages set content = $1 where case_id = 1", ['<script>alert("x")</script><img src=x>']);
    const { page } = await download();
    expect(page).toContain("default-src 'none'");
    expect(page).not.toMatch(/<script|<img|<link|https?:\/\//);
    expect(page).toContain("&#60;script&#62;");
  });

  it("says which file is missing and which has changed, and keeps the text it had read", async () => {
    await add_file("gone.pdf", Buffer.from("gone"), "supabase://made-up/gone", "words read from the lost file");
    await add_file("changed.pdf", Buffer.from("as uploaded"), "supabase://made-up/changed");
    const { page, data, zip } = await download();
    expect(data.result).toMatchObject({ files_in_case: 4, files_included: 3 });
    expect(data.result.problems).toEqual([
      expect.stringContaining("1 of 4 files couldn't be read, so it isn't in here: gone.pdf."),
      expect.stringContaining("1 of 4 files isn't the same as when uploaded: changed.pdf."),
    ]);
    expect(page.indexOf("Something isn't here")).toBeLessThan(page.indexOf("Your files (4)"));
    expect(page).toContain("words read from the lost file");
    expect(zip.file("Your files/gone.pdf")).toBeNull();
    expect(zip.file("Your files/changed.pdf")).not.toBeNull();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/gone|made-up/);
  });

  it("includes an original that only reached the intake, and leaves out our own run records there", async () => {
    await database.query("insert into intake_artifacts (intake_session_id, artifact_type, filename, storage_bucket, storage_object_path, created_at) values ($1, 'source_document', 'intake.txt', 'made-up', 'intake-only', '1'), ($1, 'intake_layer_output', 'our run', null, null, '1')", [MINE.intake]);
    const { zip, data } = await download();
    expect(await zip.file("Your files/intake.txt")!.async("string")).toBe("came by the intake");
    expect(data.records.intake_artifacts.map((row: any) => row.filename)).not.toContain("our run");
  });

  it("says so when the intake's results can't be read, or a table is on neither list", async () => {
    made_up.worked_out = null;
    await database.exec("create table a_new_kind_of_record (case_id int); insert into a_new_kind_of_record values (1), (1), (2)");
    try {
      const { data, page } = await download();
      expect(data.result.problems).toEqual([expect.stringContaining("What the intake worked out"), "2 more records are in a part of Lighthouse this download doesn't cover yet."]);
      expect(page).toContain("2 more records are in a part of Lighthouse");
    } finally {
      await database.exec("drop table a_new_kind_of_record");
    }
  });

  it("leaves one line in the case history, with counts and no names", async () => {
    await download();
    await vi.waitFor(() => expect(made_up.log_audit).toHaveBeenCalledTimes(1));
    expect(made_up.log_audit).toHaveBeenCalledWith({ caseId: 1, userId: 7, action: "whole_case_download", details: { files_in_case: 2, files_included: 2, records: IN_THE_DOWNLOAD.length } });
  });
});

describe("who can have it", () => {
  it("is the person who owns the case, and nobody else", async () => {
    expect((await ask({ case_id: 2 })).status).toBe(403);
    expect((await ask({ case_id: 99 })).status).toBe(403);
    for (const case_id of ["1", 0, -1, 1.5, null, 3_000_000_000]) expect((await ask({ case_id })).status).toBe(400);
    made_up.user = 0;
    expect((await ask()).status).toBe(401);
    expect((await fetch(`${site}/api/export/whole-case?case_id=1`)).status).toBe(404);
    expect(made_up.log_audit).not.toHaveBeenCalled();
  });
});

describe("a download that breaks off", () => {
  it("is never taken for a whole one, and leaves no line saying it happened", async () => {
    const { bytes } = await download();
    made_up.log_audit.mockClear();
    for (const part of [0, 10, bytes.length / 2, bytes.length - 5]) await expect(read_whole_case(bytes.subarray(0, part))).rejects.toThrow(WHOLE_CASE_NOT_FINISHED);

    await add_file("large.bin", LARGE, "supabase://made-up/large");
    const waiting = new Promise<http.ServerResponse>(resolve => { stall = resolve; });
    const leaving = new AbortController();
    const response = await fetch(`${site}/api/export/whole-case`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"case_id":1}', signal: leaving.signal });
    const file_response = await waiting;
    // A second one has to wait while the first is being made.
    expect((await ask()).status).toBe(409);
    leaving.abort();
    await expect(response.arrayBuffer()).rejects.toThrow();
    file_response.writeHead(200).end(LARGE);
    stall = null;
    await vi.waitFor(async () => expect((await ask()).status).toBe(200), { timeout: 5_000, interval: 50 });
    await vi.waitFor(() => expect(made_up.log_audit).toHaveBeenCalledTimes(1));
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain("didn't finish");
  });

  it("says nothing has changed when the case can't be read", async () => {
    const query = made_up.query;
    made_up.query = async (text: string, values?: unknown[]) => { if (/from public\.quotes/.test(text)) throw new Error("mine private words"); return query(text, values); };
    try {
      const response = await ask();
      expect(response.status).toBe(500);
      expect((await response.json()).error).toContain("Nothing in your case has changed.");
      expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain("private words");
    } finally {
      made_up.query = query;
    }
  });
});

it("gives each file a name that is safe on any computer, and no two the same", () => {
  const taken = new Set<string>();
  const named = ["a.pdf", "A.pdf", "a.pdf", "../../etc/passwd", "..", "", "con.txt", "x".repeat(300) + ".pdf", "né\u202egpj.exe", "Ünï 文.pdf"].map(name => name_in_folder(name, taken));
  expect(named.slice(0, 7)).toEqual(["a.pdf", "A (2).pdf", "a (3).pdf", "_.._etc_passwd", "file", "file (2)", "con_.txt"]);
  expect(named[7]).toBe(`${"x".repeat(100)}.pdf`);
  expect(named.slice(8)).toEqual(["né_gpj.exe", "Ünï 文.pdf"]);
});

it("keeps back an address wherever it sits, and never touches a person's own words", () => {
  expect(without_addresses({ details: '{"s3Key":"a","name":"b"}', token: "t", content: '{"token":"mine"}', nested: [{ storagePath: "p", kept: 1 }], link: "supabase://x/y" }))
    .toEqual({ details: { name: "b" }, content: '{"token":"mine"}', nested: [{ kept: 1 }], link: null });
});
