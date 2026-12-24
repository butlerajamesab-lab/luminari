import { createHash } from "node:crypto";
import archiver from "archiver";
import type { Express, Request, Response } from "express";
import { sdk } from "../_core/sdk";
import * as db_helpers from "../db";
import { storageGet } from "../storage";
import { DATA_FILE, FILES_FOLDER, FIRST_PAGE, LIST_FILE, notes_in_words, problems_in_words, render_first_page, render_list, type FileResult } from "./first-page";
import { find_codes, gather_case, type CaseFile, type GatheredCase } from "./gather";
import { LEFT_OUT_IN_WORDS } from "./tables";

export const WHOLE_CASE_CONTRACT = "lighthouse.whole-case.v1";
const FILE_TIMEOUT_MS = 60_000;
/** The next file is read only when less than this still waits to be sent. */
const WAITING_TO_BE_SENT = 1_048_576;

/** Reads one original. Null when it can't be read; the reason is logged without the file's name or address. */
async function read_original(file: CaseFile): Promise<Buffer | null> {
  try {
    if (!file.storage_key) throw new Error("no_storage_address");
    const { url } = await storageGet(file.storage_key);
    const response = await fetch(url, { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`status_${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const { name, message } = (error ?? {}) as { name?: string; message?: string };
    console.error("[Whole case] a file couldn't be read:", name ?? "unknown", /^(?:no_storage_address|status_\d+)$/.test(message ?? "") ? message : "");
    return null;
  }
}

function cut(text: string, characters: number, bytes: number): string {
  const kept = Array.from(text).slice(0, characters);
  while (Buffer.byteLength(kept.join("")) > bytes) kept.pop();
  return kept.join("");
}

/** The file's own name, made safe for any computer, with a number when two are the same. */
export function name_in_folder(original: string, taken: Set<string>): string {
  const plain = original.normalize("NFC").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "") || "file";
  const dot = plain.lastIndexOf(".");
  const ending = dot > 0 && plain.length - dot <= 12 ? plain.slice(dot) : "";
  // Most devices stop at 255 bytes, and one letter can take four.
  let stem = cut(ending ? plain.slice(0, dot) : plain, 100, 190);
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) stem = `${stem}_`;
  let name = `${stem}${ending}`;
  for (let number = 2; taken.has(name.toLowerCase()); number += 1) name = `${stem} (${number})${ending}`;
  taken.add(name.toLowerCase());
  return name;
}

/** The words of a plain text file. Null for anything else: a picture, a PDF, a Word file. */
function plain_text(bytes: Buffer): string | null {
  if (bytes.includes(0)) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return null; }
}

type Codes = Pick<GatheredCase, "working_codes" | "others_codes">;

async function look_for_codes(file: CaseFile, bytes: Buffer, { working_codes, others_codes }: Codes): Promise<Pick<FileResult, "link_code" | "others_link_code">> {
  if (working_codes.length === 0 && others_codes.size === 0) return { link_code: "none", others_link_code: false };
  const words = plain_text(bytes);
  const searched = words !== null && !words.startsWith("%PDF");
  const text = searched ? `${file.original_name}\n${words}` : file.original_name;
  const found = await find_codes(text, { working_codes, others_codes });
  return {
    link_code: found.own ? "found" : searched || working_codes.length === 0 ? "none" : "not_searched",
    others_link_code: found.others,
  };
}

async function check(file: CaseFile, name: string, bytes: Buffer, codes: Codes): Promise<FileResult> {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const state = file.sha256 === null ? "not_checked" : file.sha256 === sha256 ? "same_as_uploaded" : "changed";
  return { original_name: file.original_name, name, size: bytes.length, sha256, state, text: state === "changed" ? file.text : null, ...await look_for_codes(file, bytes, codes) };
}

export function render_data(gathered: GatheredCase, files: readonly FileResult[], made_at: Date): string {
  return JSON.stringify({
    contract: WHOLE_CASE_CONTRACT,
    made_at: made_at.toISOString(),
    result: {
      files_in_case: files.length,
      files_included: files.filter(file => file.name !== null).length,
      problems: problems_in_words(files, gathered),
      notes: notes_in_words(files, gathered),
    },
    left_out: LEFT_OUT_IN_WORDS,
    files: files.map(({ text: _text, link_code: _link_code, others_link_code: _others_link_code, ...file }) => file),
    records: Object.fromEntries([
      ...gathered.tables.map(({ source, rows }) => [source.table, rows]),
      ["documents", gathered.file_rows],
    ]),
    worked_out: gathered.worked_out,
  }, null, 2);
}

/** One download at a time for each account, because each one reads every file. */
const being_made = new Set<number>();

async function send_whole_case(res: Response, gathered: GatheredCase): Promise<FileResult[]> {
  const made_at = new Date();
  const archive = archiver("zip", { zlib: { level: 6 } });
  let stopped: Error | null = null;
  const stop = (reason: Error) => {
    stopped ??= reason;
    archive.abort();
    res.destroy(reason);
  };
  archive.on("error", stop);
  archive.on("warning", stop);
  res.on("close", () => { if (!res.writableFinished) stop(new Error("the download was closed")); });

  res.status(200).set({
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="my-files-${made_at.toISOString().slice(0, 10)}.zip"`,
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "X-Luminari-Export-Type": "whole-case",
  });
  archive.pipe(res);

  /** Waits for the person's connection, so a slow one never fills the server with files that are already read. */
  const sent_so_far = async () => {
    while (!stopped && archive.readableLength + res.writableLength > WAITING_TO_BE_SENT) {
      await new Promise<void>(resolve => {
        const go_on = () => { clearTimeout(timer); res.off("drain", go_on); res.off("close", go_on); resolve(); };
        const timer = setTimeout(go_on, 250);
        res.on("drain", go_on);
        res.on("close", go_on);
      });
    }
    if (stopped) throw stopped;
  };
  /** Waits until the zip has taken it. */
  const add = (content: Buffer | string, name: string, store = false) => new Promise<void>((resolve, reject) => {
    if (stopped) return reject(stopped);
    const done = () => { archive.off("entry", taken); res.off("close", closed); };
    const taken = () => { done(); resolve(); };
    const closed = () => { done(); reject(stopped ?? new Error("the download was closed")); };
    archive.on("entry", taken);
    res.on("close", closed);
    archive.append(content, { name, store, date: made_at });
  });

  const names = new Set<string>();
  const files: FileResult[] = [];
  for (const file of gathered.files) {
    await sent_so_far();
    const bytes = await read_original(file);
    if (bytes === null) {
      files.push({ original_name: file.original_name, name: null, size: file.size, sha256: file.sha256, state: "missing", text: file.text, link_code: "none", others_link_code: false });
      continue;
    }
    const name = name_in_folder(file.original_name, names);
    files.push(await check(file, name, bytes, gathered));
    await add(bytes, `${FILES_FOLDER}/${name}`, true);
  }
  await add(render_data(gathered, files, made_at), DATA_FILE);
  await add(render_list(gathered, files), LIST_FILE);
  // Last, because it says what happened to every file.
  await add(render_first_page(gathered, files, made_at), FIRST_PAGE);
  const sent = new Promise<void>((resolve, reject) => {
    res.once("finish", resolve);
    res.once("close", () => (res.writableFinished ? resolve() : reject(stopped ?? new Error("the download was closed"))));
  });
  await Promise.all([archive.finalize(), sent]);
  return files;
}

/** POST /api/export/whole-case { case_id }: everything in one case, originals included, for the person who owns it. */
export function register_whole_case_download(app: Express): void {
  app.post("/api/export/whole-case", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    let user_id: number;
    try {
      user_id = Number((await sdk.authenticateRequest(req)).id);
    } catch {
      res.status(401).json({ error: "Sign in to download your case." });
      return;
    }
    const case_id = (req.body as { case_id?: unknown } | undefined)?.case_id;
    if (typeof case_id !== "number" || !Number.isSafeInteger(case_id) || case_id <= 0 || case_id > 2_147_483_647) {
      res.status(400).json({ error: "Choose a case first." });
      return;
    }
    if (being_made.has(user_id)) {
      res.status(409).json({ error: "Your last download is still being made. Wait for it to finish, then try again." });
      return;
    }
    being_made.add(user_id);
    try {
      const case_row = await db_helpers.getCase(case_id, user_id);
      if (!case_row) {
        res.status(403).json({ error: "Only the person who owns this case can download all of it." });
        return;
      }
      const gathered = await gather_case(case_row);
      const files = await send_whole_case(res, gathered);
      await db_helpers.logAudit({
        caseId: case_id,
        userId: user_id,
        action: "whole_case_download",
        details: {
          files_in_case: files.length,
          files_included: files.filter(file => file.name !== null).length,
          records: gathered.tables.reduce((sum, { rows }) => sum + rows.length, 0),
        },
      }).catch(() => console.error(`[Whole case] the history line for case ${case_id} wasn't saved`));
    } catch (error) {
      const { name, code } = (error ?? {}) as { name?: string; code?: string };
      console.error(`[Whole case] the download for case ${case_id} didn't finish:`, name ?? "unknown", code ?? "no code");
      if (res.headersSent) res.destroy();
      else res.status(500).json({ error: "Lighthouse couldn't make your download just now. Nothing in your case has changed. Try again in a few minutes." });
    } finally {
      being_made.delete(user_id);
    }
  });
}
