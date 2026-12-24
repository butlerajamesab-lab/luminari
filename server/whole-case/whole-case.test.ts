import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import express from "express";
import JSZip from "jszip";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Two made-up cases in an in-memory database, asked for through the real route and opened as a real zip. */
const made_up = vi.hoisted(() => ({ query: null as any, user: 7, files_at: "", log_audit: vi.fn(), worked_out: null as any }));
vi.mock("../_core/sdk", () => ({ sdk: { authenticateRequest: async () => { if (!made_up.user) throw new Error("signed out"); return { id: made_up.user }; } } }));
vi.mock("../storage", () => ({ storageGet: async (key: string) => ({ key, url: `${made_up.files_at}/${encodeURIComponent(key)}` }) }));
vi.mock("../export-current", () => ({ loadCurrentCaseExportData: async () => { if (!made_up.worked_out) throw new Error("no projection"); return made_up.worked_out; } }));
vi.mock("../pg-config", async original => ({
  ...await original<typeof import("../pg-config")>(),
  create_database_pool: () => ({ on: () => undefined, query: (text: unknown, values?: unknown[]) => made_up.query(text, values) }),
  get_database_host_label: () => "made-up-cases",
}));
vi.mock("../db", () => ({
  getPool: () => ({ connect: async () => ({ query: made_up.query, release: () => undefined }) }),
  // The real owner check, on the made-up database.
  getCase: async (id: number, user_id: number) => (await vi.importActual<typeof import("../db-legacy")>("../db-legacy")).getCase(id, user_id),
  logAudit: made_up.log_audit,
}));

import * as schema from "../../drizzle/schema";
import * as cda_schema from "../../drizzle/cda-schema";
import { read_whole_case, WHOLE_CASE_NOT_FINISHED } from "../../client/src/lib/whole-case";
import { name_in_folder, register_whole_case_download } from "./route";
import { find_codes, without_addresses, without_codes } from "./gather";
import { CASE_COLUMN, FILES_TABLE, IN_THE_DOWNLOAD, LEFT_OUT } from "./tables";

const MINE = { id: 1, uuid: "11111111-1111-4111-8111-111111111111", intake: "aaaaaaaa-1111-4111-8111-111111111111", word: "mine" };
const OTHER = { id: 2, uuid: "22222222-2222-4222-8222-222222222222", intake: "aaaaaaaa-2222-4222-8222-222222222222", word: "someone_elses" };
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const PHOTO = Buffer.from([0xff, 0xd8, 0, 1, 2, 3, 250, 251]);
const LETTER = Buffer.from("A made-up letter");
const LARGE = Buffer.alloc(3_000_000, "large made-up file ");
const CODE = "c0de".repeat(16);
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
  made_up.query = (asked: string | { text: string; rowMode?: "array" }, values?: unknown[]) => typeof asked === "string"
    ? database.query(asked, values as any[])
    : database.query(asked.text, values as any[], { rowMode: asked.rowMode });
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
    create table cda_analysis_runs (id int, case_id uuid);
    insert into cda_analysis_runs values (1, '${MINE.uuid}'), (2, '${OTHER.uuid}');
    create table engine_runs (id serial primary key, case_id int, error_message text);
    insert into engine_runs (case_id, error_message) values (1, 'mine_run_record');
    create table users (id int, role text);
    insert into users values (7, 'user'), (8, 'user'), (1, 'admin'), (21, 'user'), (22, 'user');`);
  // One row of everything on the list, for each case, with a word of its own.
  const TYPES = { number: "int", text: "text", uuid: "uuid", intake: "uuid" } as const;
  for (const { table, column, key, through, show, only, order } of IN_THE_DOWNLOAD) {
    const own = through ? through.own_column : column;
    const texts = [...new Set([...show, ...(only ?? []), ...order.split(/, ?/)])].filter(name => name !== own && name !== "id");
    if (table === "intake_artifacts") texts.push("byte_size", "sha256", "storage_bucket", "storage_object_path", "metadata");
    if (table === "share_links") texts.push("token");
    if (table === "cases") texts.push("user_id int", ...getTableConfig(schema.cases).columns.map(({ name }) => name).filter(name => !["id", "user_id", ...texts].includes(name)));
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

/** Every word in every file of the zip, the names included. */
async function words_in(made: Awaited<ReturnType<typeof download>>) {
  let everything = "";
  for (const file of Object.values(made.zip.files)) everything += `${file.name}\n${await file.async("string")}\n`;
  return { ...made, everything };
}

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
    expect(data.result).toEqual({ files_in_case: 2, files_included: 2, problems: [], notes: [] });
    expect(page).not.toContain("Something isn't here");
    expect(page).toContain("mine chat_messages content");
    expect(page).toContain("mine worked-out person");
    expect(list).toContain(sha256(PHOTO));
    expect(await read_whole_case(await (await ask()).arrayBuffer())).toEqual(data.result);
  });

  it("gives help saved to the case a name a person can read", async () => {
    await database.exec("update case_resource_links set resource_name = 'made.up@office.example.org' where case_id = 1");
    try {
      const { data, everything } = await words_in(await download());
      expect(data.records.case_resource_links).toMatchObject([{ resource_name: "Name not listed" }]);
      expect(everything).not.toContain("made.up@office");
    } finally {
      await database.exec("update case_resource_links set resource_name = 'mine case_resource_links resource_name' where case_id = 1");
    }
  });

  it("has nothing from another case, and no code or storage address", async () => {
    const { everything } = await words_in(await download());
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

  it("names nothing of a case its own rows are joined to", async () => {
    // Each kind of row that points at another record, pointed at the other case.
    await database.exec(`
      alter table entity_merge_suggestions add column if not exists source_entity_id int, add column if not exists target_entity_id int;
      alter table document_correlations add column if not exists source_document_id int, add column if not exists target_document_id int;
      alter table signal_artifact_case_links_v1 add column if not exists linked_by_user_id int;
      alter table evidence_graph_edges add column if not exists from_id int, add column if not exists to_id_eg text;
      update entity_merge_suggestions set source_entity_id = 1, target_entity_id = 2;
      update document_correlations set source_document_id = 1, target_document_id = 2;
      update signal_artifact_case_links_v1 set linked_by_user_id = 8;
      update evidence_graph_edges set from_id = 1, to_id_eg = '2';`);
    const { everything, data } = await words_in(await download());
    expect(data.records.document_correlations).toEqual([expect.objectContaining({ source_document_id: 1, target_document_id: 2 })]);
    expect(everything).not.toContain(OTHER.word);
  });

  describe("an intake that is in two cases", () => {
    const share_the_intake = async () => {
      await database.query("insert into intake_artifacts (intake_session_id, artifact_type, filename, storage_bucket, storage_object_path, created_at) values ($1, 'source_document', 'someone_elses.txt', 'made-up', 'other', '1')", [OTHER.intake]);
      await database.query("insert into case_intake_links values ($1, $2)", [OTHER.intake, MINE.uuid]);
    };
    afterEach(async () => {
      await database.query("delete from case_intake_links where intake_session_id = $1 and case_uuid = $2", [OTHER.intake, MINE.uuid]);
      await database.query("update cases set user_id = 8 where id = 2");
    });

    it("is held back when the other case is someone else's, and the download says so without a detail", async () => {
      await share_the_intake();
      made_up.worked_out = { entities: [{ id: 9, name: "someone_elses relative" }] };
      const { everything, data, page } = await words_in(await download());
      expect(everything).not.toContain(OTHER.word);
      expect(data.worked_out).toBeNull();
      expect(data.records.intake_sessions).toHaveLength(1);
      expect(data.result.problems).toEqual(["Something shared with another person's case was left out. What the intake worked out together with it isn't in here either."]);
      expect(page).toContain("Something isn't here");
    });

    it("is included when both cases are the same person's, and the download says it is in both", async () => {
      await share_the_intake();
      await database.query("update cases set user_id = 7 where id = 2");
      const { everything, data, page, zip } = await words_in(await download());
      expect(await zip.file("Your files/someone_elses.txt")!.async("string")).toBe("someone_elses file");
      expect(data.records.intake_sessions).toHaveLength(2);
      expect(data.result.problems).toEqual([]);
      expect(data.result.notes).toEqual([expect.stringMatching(/^What came in through one intake \(2026-12-24 .*\) also belongs to another of your cases\. It is in here too\.$/)]);
      expect(page).toContain("Before you give this to anyone");
      // Only the intake is shared. The other case's own rows stay out.
      expect(everything).not.toContain("someone_elses chat_messages");
    });
  });

  describe("the code of a link the person shared", () => {
    const WARNING = "A link you shared appears in your own text. Anyone with this file could use it until you turn the link off.";
    const set_link = (expires_at: number, revoked_at: number | null = null) => database.query("update share_links set token = $1, label = 'for my sister', expires_at = $2, revoked_at = $3 where case_id = 1", [CODE, String(expires_at), revoked_at && String(revoked_at)]);
    const works = () => set_link(Date.now() + 60_000);
    beforeAll(() => database.exec("alter table audit_trail add column if not exists details text"));
    afterEach(async () => {
      await database.query("update share_links set token = 'mine share_links token', expires_at = '1', revoked_at = null where case_id = 1");
      await database.query("update audit_trail set details = null");
      await database.query("update chat_messages set content = 'mine chat_messages content' where case_id = 1");
    });

    it("is taken out of what Lighthouse wrote, however it is written", async () => {
      await works();
      const encoded = Array.from(CODE, mark => `%${mark.charCodeAt(0).toString(16)}`).join("");
      await database.query("update audit_trail set details = $1 where case_id = 1", [JSON.stringify({
        made: CODE, loud: `x${CODE.toUpperCase()}y`, encoded, [CODE]: 1, copied: `https://lighthouse.example.test/shared/${"ab12".repeat(16)}`, wrapped: `?next=%2Fshared%2F${"ab12".repeat(16)}`,
      })]);
      const { everything, data } = await words_in(await download());
      expect(everything.toLowerCase()).not.toContain(CODE);
      expect(everything).not.toContain(encoded);
      expect(everything).not.toContain("ab12ab12");
      expect(data.records.audit_trail[0].details).toMatchObject({ made: "[share code left out]", loud: "x[share code left out]y" });
      expect(data.records.share_links[0]).not.toHaveProperty("token");
      expect(data.records.share_links[0].label).toBe("for my sister");
      expect(data.result.notes).not.toContain(WARNING);
      expect(everything).toContain(sha256(PHOTO));
    });

    it.each([
      ["their chat", async () => { await database.query("update chat_messages set content = $1 where case_id = 1", [`I sent her ${CODE.toUpperCase()} yesterday`]); }],
      ["a file's name", async () => { await add_file(`note ${CODE}.txt`, LETTER, "supabase://made-up/letter"); }],
      ["a file's words", async () => { FILES["supabase://made-up/note"] = Buffer.from(`the link is /shared/${CODE}`); await add_file("note.txt", FILES["supabase://made-up/note"], "supabase://made-up/note"); }],
    ])("stays in %s, with a warning while the link works", async (_where, put) => {
      await works();
      await put();
      const { everything, data, page } = await words_in(await download());
      expect(everything.toLowerCase()).toContain(CODE);
      expect(data.result.notes).toContain(WARNING);
      expect(page).toContain(WARNING);
      // The link was turned off, or has run out.
      for (const [expires_at, revoked_at] of [[Date.now() + 60_000, 5], [Date.now() - 1, null]] as const) {
        await set_link(expires_at, revoked_at);
        expect((await download()).data.result.notes).toEqual([]);
      }
    });

    it("is never said to be absent from a file that can't be searched", async () => {
      await works();
      FILES["supabase://made-up/scan"] = Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 1, 2]);
      await add_file("scan.pdf", FILES["supabase://made-up/scan"], "supabase://made-up/scan");
      const { data } = await download();
      expect(data.result.notes).toEqual(["You have a shared link that still works. Lighthouse couldn't search all of these files for it: photo.jpg, scan.pdf."]);
    });
  });

  describe("the code of a link someone else shared", () => {
    const WARNING = "A link someone shared with you appears in your own text. Anyone with this file could use it.";
    const THEIRS = "beef".repeat(16);
    const set_link = (expires_at: number, revoked_at: number | null = null) => database.query("update share_links set token = $1, expires_at = $2, revoked_at = $3 where case_id = 2", [THEIRS, String(expires_at), revoked_at && String(revoked_at)]);
    const works = () => set_link(Date.now() + 60_000);
    afterEach(async () => {
      await database.query("update share_links set token = 'someone_elses share_links token', expires_at = '1', revoked_at = null where case_id = 2");
      await database.query("update chat_messages set content = 'mine chat_messages content' where case_id = 1");
    });

    const encoded = Array.from(THEIRS, mark => `%${mark.charCodeAt(0).toString(16)}`).join("");
    it.each([
      ["their chat", THEIRS, async () => { await database.query("update chat_messages set content = $1 where case_id = 1", [`She sent me /shared/${THEIRS}.`]); }],
      ["their chat, in capitals and touching other letters", THEIRS.toUpperCase(), async () => { await database.query("update chat_messages set content = $1 where case_id = 1", [`abc${THEIRS.toUpperCase()}de`]); }],
      ["their chat, written as an address can write it", encoded, async () => { await database.query("update chat_messages set content = $1 where case_id = 1", [encoded]); }],
      ["a file's name", THEIRS, async () => { await add_file(`from her ${THEIRS}.txt`, LETTER, "supabase://made-up/letter"); }],
      ["a picture's name", THEIRS, async () => { await add_file(`from her ${THEIRS}.jpg`, PHOTO, "supabase://made-up/photo"); }],
      ["a file's words", THEIRS, async () => { FILES["supabase://made-up/hers"] = Buffer.from(`open ${THEIRS} please`); await add_file("hers.txt", FILES["supabase://made-up/hers"], "supabase://made-up/hers"); }],
    ])("stays in %s, with a warning while the link works", async (_where, kept, put) => {
      await works();
      await put();
      const { everything, data, page } = await words_in(await download());
      expect(everything).toContain(kept);
      expect(data.result.notes).toEqual([WARNING]);
      expect(page).toContain(WARNING);
      expect(JSON.stringify(data.files)).not.toContain("link_code");
      for (const [expires_at, revoked_at] of [[Date.now() + 60_000, 5], [Date.now() - 1, null]] as const) {
        await set_link(expires_at, revoked_at);
        expect((await download()).data.result.notes).toEqual([]);
      }
    });

    it("is never mentioned when it isn't there, and never put there", async () => {
      await works();
      const { everything, data } = await words_in(await download());
      expect(everything).not.toContain(THEIRS);
      expect(data.result.notes).toEqual([]);
    });

    it("has its own line when the person's own link is there too", async () => {
      await works();
      await database.query("update share_links set token = $1, expires_at = $2 where case_id = 1", [CODE, String(Date.now() + 60_000)]);
      await database.query("update chat_messages set content = $1 where case_id = 1", [`${CODE} ${THEIRS}`]);
      try {
        const { notes } = (await download()).data.result;
        expect(notes.slice(0, 2)).toEqual([expect.stringMatching(/^A link you shared /), WARNING]);
      } finally {
        await database.query("update share_links set token = 'mine share_links token', expires_at = '1' where case_id = 1");
      }
    });

    describe("in a very large file", () => {
      const many = new Set(Array.from({ length: 5_000 }, (_, at) => createHash("sha256").update(String(at)).digest("hex")));
      const [wanted] = many;
      const codes = { working_codes: [CODE], others_codes: many };
      const as_address = (code: string) => Array.from(code, mark => `%${mark.charCodeAt(0).toString(16)}`).join("");

      it.each([
        ["letters a to f and digits", "ab12".repeat(5_000_000)],
        ["letters written as an address can write them", "%61".repeat(6_000_000)],
        ["the end of a code, over and over", wanted.slice(-32).repeat(600_000)],
        ["ordinary words", "the quick brown fox ".repeat(1_000_000)],
      ])("of %s, never holds up anyone else's request for long", async (_what, text) => {
        let turns = 0;
        let watching = true;
        const watch = () => { turns += 1; if (watching) setImmediate(watch); };
        setImmediate(watch);
        const started = performance.now();
        expect(await find_codes(text, codes)).toEqual({ own: false, others: false });
        const took = performance.now() - started;
        watching = false;
        // Someone else's request gets a turn at least once for each million letters, however busy the
        // computer is. The whole text takes about a second, so no single wait is long.
        expect(turns).toBeGreaterThanOrEqual(text.length / 1_000_000 - 1);
        expect(took).toBeLessThan(12_000);
      }, 20_000);

      it("finds a code wherever the pieces are cut, however it is written", async () => {
        for (const written of [wanted, wanted.toUpperCase(), as_address(wanted), `%6${wanted}`]) {
          for (let before_cut = 0; before_cut <= written.length + 1; before_cut += 1) {
            const text = `${"-".repeat(999_900 - before_cut)}${"b".repeat(100)}${written}zz`;
            expect((await find_codes(text, codes)).others, `${before_cut} before the cut`).toBe(true);
          }
        }
        for (const before_cut of [0, 1, 63, 64, 65, 190, 191, 192]) {
          expect(await find_codes(`${"-".repeat(1_000_000 - before_cut)}${as_address(CODE)}`, codes)).toEqual({ own: true, others: false });
        }
      }, 60_000);

      it("doesn't take a code with one letter wrong, or a piece of one", async () => {
        const wrong = `${wanted[0] === "a" ? "b" : "a"}${wanted.slice(1)}`;
        expect(await find_codes(`x${wrong}x ${wanted.slice(0, 63)} ${wanted.slice(1)}`, codes)).toEqual({ own: false, others: false });
      });
    });
  });

  it("covers the tables that reach a case through another one, and says so when it doesn't know one", async () => {
    await database.exec(`
      create table a_new_list (id int primary key, case_id int); insert into a_new_list values (1, 1), (2, 2);
      create table a_new_list_line (list_id int references a_new_list (id), words text); insert into a_new_list_line values (1, 'x'), (1, 'y'), (2, 'z');`);
    try {
      expect((await download()).data.result.problems).toEqual(["3 more records are in a part of Lighthouse this download doesn't cover yet."]);
    } finally {
      await database.exec("drop table a_new_list_line; drop table a_new_list");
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
    await database.query("delete from case_collaborators where case_id = 1");
    await database.exec("alter table case_collaborators add column if not exists user_id int; insert into case_collaborators (case_id, user_id, case_collaborators_access_level_enum) values (1, 21, 'READ_ONLY'), (1, 22, 'WRITE')");
    const refusals: string[] = [];
    // An admin, a helper who may read, a helper who may write, a stranger, and the owner asking for a case that isn't there.
    for (const [user, case_id] of [[1, 1], [21, 1], [22, 1], [8, 1], [7, 2], [7, 99]]) {
      made_up.user = user;
      const response = await ask({ case_id });
      expect(response.status, `account ${user}, case ${case_id}`).toBe(403);
      expect(response.headers.get("content-disposition")).toBeNull();
      refusals.push(await response.text());
    }
    expect([...new Set(refusals)]).toEqual(['{"error":"Only the person who owns this case can download all of it."}']);
    made_up.user = 7;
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
    // Read to its end: a download nobody takes waits, and keeps the next one out.
    await vi.waitFor(async () => {
      const next = await ask();
      await next.arrayBuffer();
      expect(next.status).toBe(200);
    }, { timeout: 20_000, interval: 50 });
    await vi.waitFor(() => expect(made_up.log_audit).toHaveBeenCalledTimes(1));
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain("didn't finish");
  }, 30_000);

  it("waits for a slow connection, so a large case never fills the server", async () => {
    // 40 files of 25 MB: 1,000 MB, 25 times the largest case on December 24, 2026 (39 MB).
    const FILE = Buffer.alloc(25_000_000, "large made-up file ");
    let read = 0;
    stall = response => { read += 1; response.writeHead(200).end(FILE); };
    for (let number = 0; number < 40; number += 1) await add_file(`large ${number}.bin`, FILE, "supabase://made-up/large");
    const request = http.request(`${site}/api/export/whole-case`, { method: "POST", headers: { "content-type": "application/json" } });
    const response = await new Promise<http.IncomingMessage>((resolve, reject) => { request.on("response", resolve).on("error", reject).end('{"case_id":1}'); });
    // It asks, and takes nothing for a while.
    await vi.waitFor(() => expect(read).toBe(1), { timeout: 10_000 });
    await new Promise(resolve => setTimeout(resolve, 1_000));
    expect(read).toBe(1);
    let size = 0;
    let furthest_ahead = 0;
    for await (const part of response) {
      size += part.length;
      furthest_ahead = Math.max(furthest_ahead, read * FILE.length - size);
      if (size % 7 === 0) await new Promise(resolve => setImmediate(resolve));
    }
    expect(read).toBe(40);
    expect(size).toBeGreaterThan(40 * FILE.length);
    // Measured: 31 MB read and not yet taken, at most. Without the wait, all 1,000 MB is.
    expect(furthest_ahead).toBeLessThan(3 * FILE.length);
  }, 60_000);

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

it("cuts a long name by its bytes, and keeps the ending", () => {
  const name = name_in_folder(`${"文".repeat(100)}.pdf`, new Set());
  expect(Buffer.byteLength(name)).toBeLessThanOrEqual(255);
  expect(name).toBe(`${"文".repeat(63)}.pdf`);
  const long = name_in_folder(`${"😀".repeat(100)}.pdf`, new Set([`${"😀".repeat(47)}.pdf`]));
  expect(long).toBe(`${"😀".repeat(47)} (2).pdf`);
});

it("takes out a code whatever holds it, and nothing else", () => {
  expect(without_codes({ [CODE]: [CODE, 5, null], when: "2026" }, [CODE])).toEqual({ "[share code left out]": ["[share code left out]", 5, null], when: "2026" });
  expect(without_codes(`${sha256(PHOTO)} /shared/short`, [CODE])).toBe(`${sha256(PHOTO)} /shared/short`);
});

it("keeps back an address wherever it sits, and never touches a person's own words", () => {
  expect(without_addresses({ details: '{"s3Key":"a","name":"b"}', token: "t", content: '{"token":"mine"}', nested: [{ storagePath: "p", kept: 1 }], link: "supabase://x/y" }))
    .toEqual({ details: { name: "b" }, content: '{"token":"mine"}', nested: [{ kept: 1 }], link: null });
});
