import type { GatheredCase, Row } from "./gather";
import { LEFT_OUT_IN_WORDS, SECTIONS, type Section } from "./tables";

export type FileResult = {
  original_name: string;
  /** Its name in the "Your files" folder, or null when it couldn't be read. */
  name: string | null;
  size: number | null;
  sha256: string | null;
  state: "same_as_uploaded" | "not_checked" | "changed" | "missing";
  /** The text Lighthouse read from it, kept for a file that is missing or changed. */
  text: string | null;
  /** Whether a code of the person's that still works is in it. "not_searched" when it isn't plain text. */
  link_code: "found" | "none" | "not_searched";
  /** Whether a working code of someone else's link was seen in it. False isn't proof there is none: a picture can't be searched. */
  others_link_code: boolean;
};

export const FILES_FOLDER = "Your files";
export const FIRST_PAGE = "Open this first.html";
export const DATA_FILE = "Your case.json";
export const LIST_FILE = "List of everything.csv";

const STATE_IN_WORDS: Readonly<Record<FileResult["state"], string>> = {
  same_as_uploaded: "Checked: the same as when it was uploaded",
  not_checked: "Included. There was no saved fingerprint to check it against",
  changed: "Included, but it isn't the same as when it was uploaded",
  missing: "Missing: Lighthouse couldn't read this file",
};

const escape_html = (value: string) =>
  value.replace(/[&<>"']/g, mark => `&#${mark.charCodeAt(0)};`);

const LABELS: Readonly<Record<string, string>> = {
  chat_role: "Who", checked: "Done", sha256: "Fingerprint", due_at: "Due", access_count: "Times opened",
  case_collaborators_access_level_enum: "Kind of access", missing_record_status: "Status", benefit_app_status: "Status",
  foia_request_status: "Status", remedy_status: "Status", flag_status: "Status", doc_status: "Status", path_status: "Status",
  procedural_path_label: "Path", remedy_strategy_label: "Strategy", source_lane: "Kind", as_of: "Checked for",
};
const label = (column: string) => {
  const text = LABELS[column] ?? column.replace(/([a-z])([A-Z])/g, (_all, before: string, after: string) => `${before} ${after.toLowerCase()}`).replace(/_at$/, "").replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function in_words(column: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (/(?:_at|_date|_from|^as_of)$/.test(column)) {
    const moment = new Date(typeof value === "string" && !/^\d+$/.test(value) ? value : Number(value));
    if (!Number.isNaN(moment.getTime()) && moment.getTime() > 0) return moment.toISOString().replace("T", " ").replace(/:\d\d\.\d{3}Z$/, " UTC").replace(" 00:00 UTC", "");
  }
  if (column === "checked") return Number(value) ? "Yes" : "No";
  if (column === "chat_role") return value === "user" ? "You" : "Lighthouse";
  if (Array.isArray(value)) return value.map(item => in_words("", item)).filter(Boolean).join("; ");
  if (typeof value === "object") return Object.entries(value).map(([name, item]) => [label(name), in_words(name, item)]).filter(([, item]) => item).map(([name, item]) => `${name}: ${item}`).join("; ");
  return String(value);
}

function item(row: Row, show: readonly string[]): string {
  const lines = show.map(column => [label(column), in_words(column, row[column])]).filter(([, text]) => text);
  if (lines.length === 0) return "";
  return `<li>${lines.map(([name, text]) => `<div><b>${escape_html(name)}:</b> <span>${escape_html(text)}</span></div>`).join("")}</li>`;
}

function size_in_words(size: number | null): string {
  if (size === null) return "";
  if (size < 1_024) return `${size} bytes`;
  return size < 1_048_576 ? `${(size / 1_024).toFixed(1)} KB` : `${(size / 1_048_576).toFixed(1)} MB`;
}

export function problems_in_words(files: readonly FileResult[], gathered: Pick<GatheredCase, "worked_out" | "unknown_tables" | "intakes_held_back">): string[] {
  const names = (state: FileResult["state"]) => files.filter(file => file.state === state).map(file => file.original_name || "a file with no name");
  const missing = names("missing");
  const changed = names("changed");
  const unknown = gathered.unknown_tables.reduce((sum, { count }) => sum + count, 0);
  const of_all = (count: number) => `${count} of ${files.length} ${files.length === 1 ? "file" : "files"}`;
  return [
    ...(missing.length ? [`${of_all(missing.length)} couldn't be read, so ${missing.length === 1 ? "it isn't" : "they aren't"} in here: ${missing.join(", ")}. If you still have ${missing.length === 1 ? "it" : "them"} somewhere else, keep that copy. You can also try this download again later.`] : []),
    ...(changed.length ? [`${of_all(changed.length)} ${changed.length === 1 ? "isn't" : "aren't"} the same as when uploaded: ${changed.join(", ")}. What Lighthouse has is in here. If you still have your own copy, keep it.`] : []),
    ...(gathered.intakes_held_back ? ["Something shared with another person's case was left out. What the intake worked out together with it isn't in here either."] : []),
    ...(gathered.worked_out || gathered.intakes_held_back ? [] : ["What the intake worked out from your files (people, dates and connections) couldn't be read this time. Try this download again later."]),
    ...(unknown ? [`${unknown} more ${unknown === 1 ? "record is" : "records are"} in a part of Lighthouse this download doesn't cover yet.`] : []),
  ];
}

/** What a person should know before giving the zip to someone. Nothing is missing because of these. */
export function notes_in_words(files: readonly FileResult[], gathered: Pick<GatheredCase, "working_codes" | "code_in_own_words" | "others_code_in_own_words" | "intakes_in_another_case">): string[] {
  const not_searched = gathered.working_codes.length ? files.filter(file => file.name !== null && file.link_code === "not_searched").map(file => file.original_name || "a file with no name") : [];
  const shared = gathered.intakes_in_another_case;
  return [
    ...(gathered.code_in_own_words || files.some(file => file.link_code === "found") ? ["A link you shared appears in your own text. Anyone with this file could use it until you turn the link off."] : []),
    ...(gathered.others_code_in_own_words || files.some(file => file.others_link_code) ? ["A link someone shared with you appears in your own text. Anyone with this file could use it."] : []),
    ...(not_searched.length ? [`You have a shared link that still works. Lighthouse couldn't search all of ${not_searched.length === 1 ? "this file" : "these files"} for it: ${not_searched.join(", ")}.`] : []),
    ...(shared.length ? [`What came in through ${shared.length === 1 ? "one intake" : `${shared.length} intakes`} (${shared.map(when => in_words("created_at", when)).join(", ")}) also belongs to another of your cases. It is in here too.`] : []),
  ];
}

const list = (rows: readonly Row[], show: readonly string[]) => rows.map(row => item(row, show)).join("");

const WORKED_OUT: readonly [part: string, title: string, show: readonly string[]][] = [
  ["entities", "People and organizations", ["name", "type", "description"]],
  ["chronology", "Dates and events", ["title", "event_text", "dateOccurred", "date"]],
  ["relationships", "Connections", ["from", "to", "relationshipType", "description"]],
  ["state_transitions", "Changes over time", ["to_state", "transition_date", "source_text"]],
  ["claim_candidates", "Points your files may support, not yet confirmed", ["claim_type_name", "claim_domain", "unresolved_elements"]],
  ["verification_records", "What was checked", ["fact_key", "verification_state"]],
];

/** The rows of one part, with names in place of the numbers that join people to a connection. */
function worked_out_rows(gathered: GatheredCase, part: string): Row[] {
  const rows = gathered.worked_out?.[part];
  if (!Array.isArray(rows)) return [];
  if (part !== "relationships") return rows as Row[];
  const people = gathered.worked_out?.entities;
  const names = new Map((Array.isArray(people) ? people as Row[] : []).map(person => [String(person.id), person.name]));
  return (rows as Row[]).map(row => ({ ...row, from: names.get(String(row.sourceEntityId)), to: names.get(String(row.targetEntityId)) }));
}

/** One page with no scripts and nothing fetched, so it opens on any device, offline. */
export function render_first_page(gathered: GatheredCase, files: readonly FileResult[], made_at: Date): string {
  const problems = problems_in_words(files, gathered);
  const notes = notes_in_words(files, gathered);
  const part = (title: string, count: number, items: string) => count === 0 ? "" :
    `<details${count <= 5 ? " open" : ""}><summary>${escape_html(title)} (${count})</summary>${items ? `<ul>${items}</ul>` : `<p>These are in "${DATA_FILE}".</p>`}</details>`;
  const section = (key: Section) => {
    const inside = gathered.tables.filter(({ source }) => source.section === key && source.table !== "cases")
      .map(({ source, rows }) => part(source.title, rows.length, source.show.length ? list(rows, source.show) : ""))
      .join("");
    const worked_out = key === "found" && gathered.worked_out
      ? WORKED_OUT.map(([name, title, show]) => {
        const rows = worked_out_rows(gathered, name);
        return part(title, rows.length, list(rows, show));
      }).join("")
      : "";
    return inside || worked_out ? `<section><h2>${SECTIONS[key]}</h2>${worked_out}${inside}</section>` : "";
  };
  const file_items = files.map(file => {
    const shown = escape_html(file.name ?? (file.original_name || "A file with no name"));
    return `<li>${file.name ? `<a href="${encodeURIComponent(FILES_FOLDER)}/${encodeURIComponent(file.name).replace(/'/g, "%27")}">${shown}</a>` : `<b>${shown}</b>`} ${escape_html(size_in_words(file.size))}<div>${STATE_IN_WORDS[file.state]}.</div>${file.name !== null && file.name !== file.original_name ? `<div>Its name when it was uploaded: ${escape_html(file.original_name || "none")}</div>` : ""}${file.text ? `<details><summary>The text Lighthouse read from it</summary><pre>${escape_html(file.text)}</pre></details>` : ""}</li>`;
  }).join("");
  const name = in_words("name", gathered.case_row.name) || "Your case";
  const description = in_words("description", gathered.case_row.description);

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="referrer" content="no-referrer">
<title>${escape_html(name)}</title><style>
:root{color-scheme:light dark}body{font:1rem/1.55 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1.25rem 1rem 3rem;overflow-wrap:anywhere}
h1{font-size:1.6rem;line-height:1.25}h2{font-size:1.2rem;margin:2.25rem 0 .5rem}ul{padding-left:1.1rem;margin:.5rem 0}li{margin:.75rem 0}span,p.own{white-space:pre-wrap}pre{white-space:pre-wrap;font:inherit}
summary{cursor:pointer;padding:.6rem 0;font-weight:600}a{display:inline-block;padding:.2rem 0}.problems{border:2px solid;border-radius:.5rem;padding:.25rem 1rem;margin:1.25rem 0}
</style></head><body>
<h1>${escape_html(name)}</h1>
<p>Everything Lighthouse holds in this case, as of ${made_at.toISOString().slice(0, 16).replace("T", " ")} UTC. This page works without the internet and without an account.</p>
${problems.length ? `<div class="problems"><h2 style="margin-top:.75rem">Something isn't here</h2><ul>${problems.map(problem => `<li>${escape_html(problem)}</li>`).join("")}</ul></div>` : ""}
${notes.length ? `<div class="problems"><h2 style="margin-top:.75rem">Before you give this to anyone</h2><ul>${notes.map(note => `<li>${escape_html(note)}</li>`).join("")}</ul></div>` : ""}
${description ? `<h2>Your case</h2><p class="own">${escape_html(description)}</p>` : ""}
<section><h2>Your files (${files.length})</h2>${files.length ? `<p>If a link doesn't open, unzip the whole download first, then open this page again.</p><ul>${file_items}</ul>` : "<p>There are no files in this case.</p>"}</section>
${(Object.keys(SECTIONS) as Section[]).map(section).join("\n")}
<section><h2>What isn't in here, and why</h2><ul>${LEFT_OUT_IN_WORDS.map(line => `<li>${escape_html(line)}</li>`).join("")}</ul></section>
<section><h2>The other two files</h2><p>"${DATA_FILE}" holds the same information, in full, for a computer to read. "${LIST_FILE}" lists every file with its size and its SHA-256 fingerprint, so anyone can check that a file hasn't changed. It opens in a spreadsheet.</p></section>
</body></html>
`;
}

const cell = (value: string | number | null) => {
  const text = value === null ? "" : String(value);
  // A spreadsheet runs a cell that starts with one of these. The mark in front stops it.
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

export function render_list(gathered: GatheredCase, files: readonly FileResult[]): string {
  const lines: (string | number | null)[][] = [
    ["What", "Name", "Name when uploaded", "How many", "Size in bytes", "SHA-256", "State"],
    ...files.map(file => ["File", file.name ?? file.original_name, file.original_name, 1, file.size, file.sha256, STATE_IN_WORDS[file.state]]),
    ...gathered.tables.filter(({ rows }) => rows.length).map(({ source, rows }) => ["Records", source.title, null, rows.length, null, null, `In "${DATA_FILE}"`]),
  ];
  return `\ufeff${lines.map(line => line.map(cell).join(",")).join("\r\n")}\r\n`;
}
