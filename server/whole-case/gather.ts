import type { PoolClient } from "pg";
import { getPool } from "../db";
import { loadCurrentCaseExportData } from "../export-current";
import { CASE_COLUMN, FILES_TABLE, IN_THE_DOWNLOAD, LEFT_OUT, type CaseKey, type CaseTable } from "./tables";
import { shown_saved_help } from "../services/shown-entry";

export type Row = Record<string, unknown>;
export type CaseFile = {
  original_name: string;
  size: number | null;
  sha256: string | null;
  text: string | null;
  /** Where the original is kept. It never leaves the server. */
  storage_key: string | null;
};
export type GatheredCase = {
  case_row: Row;
  tables: { source: CaseTable; rows: Row[] }[];
  file_rows: Row[];
  files: CaseFile[];
  /** What the intake worked out: people, dates, connections, checks. Null when it couldn't be read. */
  worked_out: Record<string, unknown> | null;
  /** Tables of the live database that hold rows of this case and are on neither list. */
  unknown_tables: { table: string; count: number }[];
  /** Intakes that also belong to a case of another account. Nothing from them is in the download. */
  intakes_held_back: number;
  /** When each intake came in that also belongs to another case of the same person. They are in the download. */
  intakes_in_another_case: string[];
  /** The codes of the owner's links that still open. They never leave the server. */
  working_codes: string[];
  /** Whether one of those codes is in the person's own words, which are never changed. */
  code_in_own_words: boolean;
  /** The codes of links other people shared that still open. They never leave the server. */
  others_codes: ReadonlySet<string>;
  /** Whether one of those is in the person's own words. */
  others_code_in_own_words: boolean;
};

const WORKED_OUT_PARTS = [
  "summary", "entities", "entity_roles", "chronology", "relationships", "verification_records",
  "state_transitions", "patterns", "cascades", "claim_candidates",
] as const;

/** Storage addresses and sharing codes stay on the server, wherever they sit in a row. */
const KEPT_BACK = /^(?:s3_?(?:key|url)|storage_?(?:key|path|bucket|object_?path)|file_?url|download_?url|signed_?url|(?:share_?)?token)$/i;
const STORAGE_ADDRESS = /^(?:supabase|s3):\/\/\S+$/;
/** A person's own words are never read as data, even when they look like it. */
const OWN_WORDS = new Set(["text_content", "content", "body", "letter_content", "document_content", "notes", "description", "message"]);

export function without_addresses(value: unknown, column = ""): unknown {
  if (typeof value === "string") {
    if (OWN_WORDS.has(column)) return value;
    if (STORAGE_ADDRESS.test(value)) return null;
    if (/^\s*[[{]/.test(value)) {
      try { return without_addresses(JSON.parse(value)); } catch { return value; }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(item => without_addresses(item));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([name]) => !KEPT_BACK.test(name))
      .map(([name, item]) => [name, without_addresses(item, name)]));
  }
  return value;
}

const CODE_LEFT_OUT = "[share code left out]";
/** A sharing code right after its page's address, as it is in a copied link. */
const COPIED_LINK = /((?:\/|%2f)(?:shared|invite)(?:\/|%2f))[0-9a-f]{64}/gi;
/** Finds a code in capitals too, and written the way an address can write it (%63 for c). */
const code_pattern = (code: string) => new RegExp(Array.from(code, mark =>
  `(?:${mark.replace(/\W/g, "\\$&")}|%${mark.charCodeAt(0).toString(16)}|%${mark.toUpperCase().charCodeAt(0).toString(16)})`).join(""), "gi");

/** Takes sharing codes out of what Lighthouse wrote. A person's own words and files are never changed. */
export function without_codes<T>(value: T, codes: readonly string[]): T {
  const patterns = codes.map(code_pattern);
  const clean = (item: unknown): unknown => {
    if (typeof item === "string") return patterns.reduce((kept, pattern) => kept.replace(pattern, CODE_LEFT_OUT), item.replace(COPIED_LINK, `$1${CODE_LEFT_OUT}`));
    if (Array.isArray(item)) return item.map(clean);
    if (item !== null && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([name, inside]) => [clean(name), clean(inside)]));
    return item;
  };
  return clean(value) as T;
}
const holds_code = (text: string, codes: readonly string[]) => codes.some(code => code_pattern(code).test(text));

const CODE_LENGTH = 64;
/** 0 to 15 for a letter or digit a code is made of, in capitals or not. 16 for anything else. */
const digit_of = (mark: number) => mark >= 48 && mark <= 57 ? mark - 48 : mark >= 97 && mark <= 102 ? mark - 87 : mark >= 65 && mark <= 70 ? mark - 55 : 16;

/** Looks for many codes at once in one pass, however they are written. Each place is checked by its last few marks before anything longer is compared. */
function finder(codes: ReadonlySet<string>): (text: string, reads_marks: boolean) => boolean {
  const endings = new Set<number>();
  const may_end_here = new Uint8Array(65_536);
  for (const code of codes) {
    if (!/^[0-9a-f]{64}$/.test(code)) continue;
    const ending = parseInt(code.slice(-8), 16);
    endings.add(ending);
    may_end_here[ending & 0xffff] = 1;
  }
  return (text, reads_marks) => {
    if (endings.size === 0) return false;
    const last = new Uint8Array(CODE_LENGTH);
    let run = 0;
    let ending = 0;
    for (let at = 0; at < text.length; at += 1) {
      let digit = digit_of(text.charCodeAt(at));
      // An address can write "a" as %61.
      if (reads_marks && text.charCodeAt(at) === 37 && at + 2 < text.length) {
        const high = digit_of(text.charCodeAt(at + 1));
        const low = digit_of(text.charCodeAt(at + 2));
        if ((high === 3 || high === 4 || high === 6) && low < 16) {
          digit = digit_of(high * 16 + low);
          if (digit < 16) at += 2;
        }
      }
      if (digit === 16) { run = 0; continue; }
      last[run % CODE_LENGTH] = digit;
      run += 1;
      ending = ((ending << 4) | digit) >>> 0;
      if (run < CODE_LENGTH || may_end_here[ending & 0xffff] === 0 || !endings.has(ending)) continue;
      let written = "";
      for (let back = 0; back < CODE_LENGTH; back += 1) written += last[(run + back) % CODE_LENGTH].toString(16);
      if (codes.has(written)) return true;
    }
    return false;
  };
}

const PIECE = 1_000_000;
/** One mark can take three (%61), so a code that starts at the end of a piece still fits in what follows. */
const OVERLAP = CODE_LENGTH * 3 - 1;

/** Looks through a text of any size in pieces, and lets everyone else's requests run between them. */
export async function find_codes(text: string, { working_codes, others_codes }: { working_codes: readonly string[]; others_codes: ReadonlySet<string> }): Promise<{ own: boolean; others: boolean }> {
  const holds_others = finder(others_codes);
  const found = { own: false, others: false };
  if (working_codes.length === 0 && others_codes.size === 0) return found;
  for (let start = 0; start < text.length; start += PIECE) {
    const piece = text.slice(start, start + PIECE + OVERLAP);
    found.own ||= holds_code(piece, working_codes);
    // Read both ways, because "%6" right before a code would otherwise take its first letter.
    found.others ||= holds_others(piece, false) || (piece.includes("%") && holds_others(piece, true));
    if (start + PIECE < text.length) await new Promise<void>(resolve => { setImmediate(resolve); });
  }
  return found;
}

const MATCH: Readonly<Record<CaseKey, (column: string) => string>> = {
  number: column => `${column} = $1::int`,
  text: column => `${column} in ($1::text, $2::text)`,
  uuid: column => `${column} = $2::uuid`,
  intake: column => `${column} = any($3::uuid[])`,
};
/** Every query is given all three, so each one names them all. */
const KEYS = "($1::int is not null or $2::uuid is null or $3::uuid[] is null)";

function where(source: CaseTable): string {
  const own = source.through
    ? `t.${source.through.own_column} in (select p.${source.through.column} from public.${source.through.table} p where ${MATCH[source.key](`p.${source.column}`)})`
    : MATCH[source.key](`t.${source.column}`);
  return `${KEYS} and ${own}${source.except ? ` and (${source.except}) is not true` : ""}`;
}

const words = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
function case_file(name: unknown, size: unknown, sha256: unknown, text: unknown, storage_key: unknown): CaseFile {
  return {
    original_name: words(name) ?? "",
    size: size === null || size === undefined ? null : Number(size),
    sha256: typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256) ? sha256 : null,
    text: words(text),
    storage_key: words(storage_key),
  };
}

/** Reads the whole case at one moment, so nothing can change between counting and reading. Nothing is written. */
export async function gather_case(case_row: { id: number; userId: number } & Row): Promise<GatheredCase> {
  const { id: case_id, userId: owner_id } = case_row;
  const client: PoolClient = await getPool().connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    await client.query("set local statement_timeout = '30s'");
    const { rows: columns } = await client.query<{ table_name: string; column_name: string }>(
      `select c.table_name, c.column_name from information_schema.columns c
       join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and t.table_type = 'BASE TABLE'`,
    );
    const present = new Set(columns.map(column => column.table_name));

    const { rows: [bridge] } = present.has("case_identity_bridge")
      ? await client.query<{ case_uuid: string }>("select case_uuid from public.case_identity_bridge where legacy_case_id = $1", [case_id])
      : { rows: [] };
    const case_uuid = bridge?.case_uuid ?? null;
    // An intake can belong to two cases. When the other one is another account's, it may hold that person's words.
    const { rows: all_links } = case_uuid && present.has("case_intake_links")
      ? await client.query<{ intake_session_id: string; another_case: boolean; another_person: boolean }>(
        `select l.intake_session_id,
                bool_or(l.case_uuid <> $1::uuid) as another_case,
                bool_or(l.case_uuid <> $1::uuid and c.user_id is distinct from $2::int) as another_person
         from public.case_intake_links l
         left join public.case_identity_bridge b on b.case_uuid = l.case_uuid
         left join public.cases c on c.id = b.legacy_case_id
         where l.intake_session_id in (select intake_session_id from public.case_intake_links where case_uuid = $1::uuid)
         group by l.intake_session_id`, [case_uuid, owner_id])
      : { rows: [] };
    const links = all_links.filter(link => !link.another_person);
    const intakes_held_back = all_links.length - links.length;
    const keys = [case_id, case_uuid, links.map(link => link.intake_session_id)];
    const { rows: shared } = present.has("share_links")
      ? await client.query<{ token: string; still_opens: boolean }>(
        `select s.token, s.revoked_at is null and s.expires_at::bigint > $2::bigint as still_opens
         from public.share_links s join public.cases c on c.id = s.case_id where c.user_id = $1 and s.token <> ''`, [owner_id, Date.now()])
      : { rows: [] };
    const codes = shared.map(({ token }) => token);
    const { rows: from_others } = present.has("share_links")
      ? await client.query<{ token: string }>(
        `select lower(s.token) as token from public.share_links s left join public.cases c on c.id = s.case_id
         where c.user_id is distinct from $1::int and s.revoked_at is null and s.expires_at::bigint > $2::bigint`, [owner_id, Date.now()])
      : { rows: [] };
    const others_codes = new Set(from_others.map(({ token }) => token));

    const read = async (table: string, condition: string, order: string) => {
      const { rows: [{ count }] } = await client.query<{ count: number }>(`select count(*)::int as count from public.${table} t where ${condition}`, keys);
      if (count === 0) return [];
      const { rows } = await client.query<{ row: Row }>(`select to_jsonb(t) as row from public.${table} t where ${condition} order by ${order}`, keys);
      if (rows.length !== count) throw new Error(`whole case: ${table} gave ${rows.length} of ${count} rows`);
      return rows.map(({ row }) => row);
    };

    // What Lighthouse wrote about the case. The name a person gave a link is their own, and stays.
    const clean_history = (source: CaseTable, row: Row): Row =>
      source.section === "history" && source.table !== "share_links" ? without_codes(row, codes) : row;
    const tables: GatheredCase["tables"] = [];
    for (const source of IN_THE_DOWNLOAD) {
      if (!present.has(source.table) || (source.through && !present.has(source.through.table))) continue;
      const stored = await read(source.table, where(source), source.order);
      const rows = source.table === "case_resource_links" ? stored.map(shown_saved_help) : stored;
      tables.push({
        source,
        rows: rows.map(row => clean_history(source, without_addresses(source.only ? Object.fromEntries(source.only.map(name => [name, row[name] ?? null])) : row) as Row)),
      });
    }
    const documents = await read(FILES_TABLE, `${KEYS} and t.case_id = $1::int`, "id");
    // An original that reached the intake but never became a document is still the person's file.
    const only_in_intake = present.has("intake_artifacts")
      ? (await read("intake_artifacts", `${KEYS} and ${MATCH.intake("t.intake_session_id")} and t.artifact_type = 'source_document' and t.storage_object_path is not null`, "created_at"))
        .filter(row => !documents.some(document => document.sha256_hash === row.sha256))
      : [];

    const known = new Set([...IN_THE_DOWNLOAD.map(source => source.table), FILES_TABLE, ...Object.keys(LEFT_OUT)]);
    const every_key = [String(case_id), case_uuid, ...links.map(link => link.intake_session_id)].filter(Boolean);
    const unknown_tables: GatheredCase["unknown_tables"] = [];
    for (const { table_name, column_name } of columns) {
      if (known.has(table_name) || !CASE_COLUMN.test(column_name) || !/^[a-z0-9_]+$/.test(table_name)) continue;
      const { rows: [{ count }] } = await client.query<{ count: number }>(
        `select count(*)::int as count from public.${table_name} t where t.${column_name}::text = any($1::text[])`,
        [every_key],
      );
      if (count > 0) unknown_tables.push({ table: table_name, count });
    }
    // A table that names no case, but points at a table that does.
    const { rows: pointing } = await client.query<{ child: string; own_column: string; parent: string; parent_column: string }>(
      `select child.relname as child, own.attname as own_column, parent.relname as parent, target.attname as parent_column
       from pg_constraint k
       join pg_class child on child.oid = k.conrelid
       join pg_class parent on parent.oid = k.confrelid
       join pg_attribute own on own.attrelid = k.conrelid and own.attnum = k.conkey[1]
       join pg_attribute target on target.attrelid = k.confrelid and target.attnum = k.confkey[1]
       where k.contype = 'f' and cardinality(k.conkey) = 1 and k.connamespace = 'public'::regnamespace
       order by 1, 2`,
    );
    for (const { child, own_column, parent, parent_column } of pointing) {
      const key = columns.find(column => column.table_name === parent && CASE_COLUMN.test(column.column_name))?.column_name ?? (parent === "cases" ? "id" : null);
      if (!key || known.has(child) || !present.has(child) || columns.some(column => column.table_name === child && CASE_COLUMN.test(column.column_name))) continue;
      if (![child, own_column, parent, parent_column].every(name => /^[a-z0-9_]+$/.test(name))) continue;
      const { rows: [{ count }] } = await client.query<{ count: number }>(
        `select count(*)::int as count from public.${child} t where t.${own_column} in (select p.${parent_column} from public.${parent} p where p.${key}::text = any($1::text[]))`,
        [every_key],
      );
      if (count > 0) unknown_tables.push({ table: child, count });
    }
    await client.query("commit");

    let worked_out: GatheredCase["worked_out"] = null;
    // The intake's results are worked out from all of the case's intakes together, so they can't be split.
    if (intakes_held_back === 0) try {
      const projection = await loadCurrentCaseExportData(case_row, case_id) as unknown as Record<string, unknown>;
      worked_out = without_addresses(Object.fromEntries(WORKED_OUT_PARTS.map(part => [part, projection[part] ?? null]))) as Record<string, unknown>;
    } catch (error) {
      const { name, code } = (error ?? {}) as { name?: string; code?: string };
      console.error(`[Whole case] what the intake worked out for case ${case_id} couldn't be read:`, name ?? "unknown", code ?? "no code");
    }

    const files = [
      ...documents.map(row => case_file(row.filename, row.file_size, row.sha256_hash, row.text_content, row.s3_key)),
      ...only_in_intake.map(row => case_file(row.filename, row.byte_size, row.sha256, null,
        row.storage_bucket ? `supabase://${row.storage_bucket}/${String(row.storage_object_path).replace(/^\/+/, "")}` : row.storage_object_path)),
    ];
    const file_rows = documents.map(row => without_addresses(row) as Row);
    const working_codes = shared.filter(({ still_opens }) => still_opens).map(({ token }) => token);
    const every_word = JSON.stringify([tables.map(({ rows }) => rows), file_rows, worked_out]);
    const in_own_words = await find_codes(every_word, { working_codes, others_codes });
    const in_another_case = new Set(links.filter(link => link.another_case).map(link => link.intake_session_id));
    return {
      case_row: tables.find(({ source }) => source.table === "cases")?.rows[0] ?? {},
      tables,
      file_rows,
      files,
      worked_out,
      unknown_tables,
      intakes_held_back,
      intakes_in_another_case: (tables.find(({ source }) => source.table === "intake_sessions")?.rows ?? [])
        .filter(row => in_another_case.has(String(row.intake_session_id))).map(row => String(row.created_at)),
      working_codes,
      code_in_own_words: in_own_words.own,
      others_codes,
      others_code_in_own_words: in_own_words.others,
    };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
