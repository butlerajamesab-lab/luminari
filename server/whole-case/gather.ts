import type { PoolClient } from "pg";
import { getPool } from "../db";
import { loadCurrentCaseExportData } from "../export-current";
import { CASE_COLUMN, FILES_TABLE, IN_THE_DOWNLOAD, LEFT_OUT, type CaseKey, type CaseTable } from "./tables";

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
export async function gather_case(case_row: { id: number } & Row): Promise<GatheredCase> {
  const case_id = case_row.id;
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
    const { rows: links } = case_uuid && present.has("case_intake_links")
      ? await client.query<{ intake_session_id: string }>("select distinct intake_session_id from public.case_intake_links where case_uuid = $1", [case_uuid])
      : { rows: [] };
    const keys = [case_id, case_uuid, links.map(link => link.intake_session_id)];

    const read = async (table: string, condition: string, order: string) => {
      const { rows: [{ count }] } = await client.query<{ count: number }>(`select count(*)::int as count from public.${table} t where ${condition}`, keys);
      if (count === 0) return [];
      const { rows } = await client.query<{ row: Row }>(`select to_jsonb(t) as row from public.${table} t where ${condition} order by ${order}`, keys);
      if (rows.length !== count) throw new Error(`whole case: ${table} gave ${rows.length} of ${count} rows`);
      return rows.map(({ row }) => row);
    };

    const tables: GatheredCase["tables"] = [];
    for (const source of IN_THE_DOWNLOAD) {
      if (!present.has(source.table) || (source.through && !present.has(source.through.table))) continue;
      const rows = await read(source.table, where(source), source.order);
      tables.push({
        source,
        rows: rows.map(row => without_addresses(source.only ? Object.fromEntries(source.only.map(name => [name, row[name] ?? null])) : row) as Row),
      });
    }
    const documents = await read(FILES_TABLE, `${KEYS} and t.case_id = $1::int`, "id");
    // An original that reached the intake but never became a document is still the person's file.
    const only_in_intake = present.has("intake_artifacts")
      ? (await read("intake_artifacts", `${KEYS} and ${MATCH.intake("t.intake_session_id")} and t.artifact_type = 'source_document' and t.storage_object_path is not null`, "created_at"))
        .filter(row => !documents.some(document => document.sha256_hash === row.sha256))
      : [];

    const known = new Set([...IN_THE_DOWNLOAD.map(source => source.table), FILES_TABLE, ...Object.keys(LEFT_OUT)]);
    const unknown_tables: GatheredCase["unknown_tables"] = [];
    for (const { table_name, column_name } of columns) {
      if (known.has(table_name) || !CASE_COLUMN.test(column_name) || !/^[a-z0-9_]+$/.test(table_name)) continue;
      const { rows: [{ count }] } = await client.query<{ count: number }>(
        `select count(*)::int as count from public.${table_name} t where t.${column_name}::text = any($1::text[])`,
        [[String(case_id), case_uuid, ...links.map(link => link.intake_session_id)].filter(Boolean)],
      );
      if (count > 0) unknown_tables.push({ table: table_name, count });
    }
    await client.query("commit");

    let worked_out: GatheredCase["worked_out"] = null;
    try {
      const projection = await loadCurrentCaseExportData(case_row, case_id) as unknown as Record<string, unknown>;
      worked_out = without_addresses(Object.fromEntries(WORKED_OUT_PARTS.map(part => [part, projection[part] ?? null]))) as Record<string, unknown>;
    } catch (error) {
      const { name, code } = (error ?? {}) as { name?: string; code?: string };
      console.error(`[Whole case] what the intake worked out for case ${case_id} couldn't be read:`, name ?? "unknown", code ?? "no code");
    }

    return {
      case_row: tables.find(({ source }) => source.table === "cases")?.rows[0] ?? {},
      tables,
      file_rows: documents.map(row => without_addresses(row) as Row),
      files: [
        ...documents.map(row => case_file(row.filename, row.file_size, row.sha256_hash, row.text_content, row.s3_key)),
        ...only_in_intake.map(row => case_file(row.filename, row.byte_size, row.sha256, null,
          row.storage_bucket ? `supabase://${row.storage_bucket}/${String(row.storage_object_path).replace(/^\/+/, "")}` : row.storage_object_path)),
      ],
      worked_out,
      unknown_tables,
    };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
