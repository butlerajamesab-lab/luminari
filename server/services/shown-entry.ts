import { OFFICE_FAMILY_ONE } from "@shared/office-families";

/**
 * What an entry in our own lists may show a person.
 *
 * Some imported entries have an email address where the name should be, or raw
 * Word code or "[object Object]" where a phone or a description should be. The
 * stored rows are repaired separately. Until then, and whenever an import does
 * it again, those values are replaced here as the entry is read.
 *
 * Only our own reference entries pass through here: never a case, a document,
 * a quote, a letter or anything a person wrote.
 */
export const NAME_NOT_LISTED = "Name not listed";

/** The whole value is one address. "Clinic @ School" and "WORK@Main" are names. */
const WHOLE_EMAIL = String.raw`^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$`;
/** An opening or closing tag of a Word document, such as <w:tc> or </w:r>. */
const WORD_TAG = "</?(w|wp|wps|w10|w14|w15|mc):[A-Za-z]";
const NOT_TEXT = "[object Object]";
/**
 * Only signs and pictures, with or without the word "undefined", such as "📞 undefined".
 * The signs are listed by code, so a name in any language's letters is never taken for one.
 */
const MARKS = String.raw`[\u0001-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u00A9\u2000-\u2BFF\uFE0F\U0001F000-\U0001FAFF]*`;
const NO_NAME = `^${MARKS}(undefined)?${MARKS}$`;
const NO_NAME_HERE = new RegExp(NO_NAME.replace(/\\U000([0-9A-F]{5})/g, String.raw`\u{$1}`), "iu");

export function is_whole_email(value: unknown): boolean {
  return typeof value === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

export function is_raw_code(value: unknown): boolean {
  return typeof value === "string" && (value.trim() === NOT_TEXT || /<\/?(?:w|wp|wps|w10|w14|w15|mc):[A-Za-z]/.test(value));
}

/** A name nobody could read as one: an address, raw code, only signs, or "[object Object]" anywhere in it. A blank one is left to the page. */
function is_no_name(name: string): boolean {
  return is_whole_email(name) || is_raw_code(name) || name.includes(NOT_TEXT) || (name.trim() !== "" && NO_NAME_HERE.test(name));
}

/** The value, or null when it is raw code. */
export function shown_text<T>(value: T): T | null {
  return is_raw_code(value) ? null : value;
}

/** An office's kind in words. Left out when it is only a code, such as "va_vamc" or "hq". */
function kind_in_words(kind: unknown): string | null {
  return typeof kind === "string" && /^[a-z][a-z0-9_']*$/.test(kind) && !/^(?:va_.*|hq)$/.test(kind) ? kind.replaceAll("_", " ") : null;
}

/** The name, or what the entry itself says about the office when the name can't be shown. */
export function shown_name(name: string, office: { agency_key?: unknown; office_type?: unknown; city?: unknown } = {}): string {
  if (!is_no_name(name)) return name;
  const agency = typeof office.agency_key === "string" ? OFFICE_FAMILY_ONE[office.agency_key] : undefined;
  const kind = kind_in_words(office.office_type);
  const what = [agency, kind === agency?.toLowerCase() ? null : kind].filter(Boolean);
  const city = typeof office.city === "string" ? office.city.trim() : "";
  return what.length > 0 ? [...what, ...(city ? [city] : [])].join(", ") : NAME_NOT_LISTED;
}

const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** True in SQL for a value shown_text leaves out. */
export function raw_code_sql(value: string): string {
  return `(btrim(${value}) = ${quoted(NOT_TEXT)} or ${value} ~ ${quoted(WORD_TAG)})`;
}

/** shown_text for a text column. */
export function shown_text_sql(value: string): string {
  return `case when ${raw_code_sql(value)} then null else ${value} end`;
}

/** shown_name for a text column. The office's agency, kind and city are SQL text values too. */
export function shown_name_sql(name: string, office?: { agency_key: string; office_type: string; city: string }): string {
  const instead = office ? `case when coalesce(${agency_sql(office.agency_key)}, ${kind_sql(office.office_type)}) is null then ${quoted(NAME_NOT_LISTED)}
      else concat_ws(', ', ${agency_sql(office.agency_key)}, nullif(${kind_sql(office.office_type)}, coalesce(lower(${agency_sql(office.agency_key)}), '')), nullif(btrim(${office.city}), '')) end` : quoted(NAME_NOT_LISTED);
  return `case when btrim(${name}) ~ ${quoted(WHOLE_EMAIL)} or ${raw_code_sql(name)} or strpos(${name}, ${quoted(NOT_TEXT)}) > 0 or (${name} ~ '[^[:space:]]' and ${name} ~* ${quoted(NO_NAME)}) then ${instead} else ${name} end`;
}

/** What the map calls a record: its name, or its organization's, or its kind and the start of its reference. */
export function shown_record_label_sql(record = ""): string {
  const at = record && `${record}.`;
  const shown = (field: string) => `nullif(nullif(${shown_name_sql(`${at}${field}`)},''),${quoted(NAME_NOT_LISTED)})`;
  return `coalesce(${shown("name")},${shown("organization_name")},${at}object_class || ' ' || left(${at}object_ref,16))`;
}

function agency_sql(key: string): string {
  return `case ${key} ${Object.entries(OFFICE_FAMILY_ONE).map(([family, label]) => `when ${quoted(family)} then ${quoted(label)}`).join(" ")} end`;
}

function kind_sql(kind: string): string {
  return `case when ${kind} ~ '^[a-z][a-z0-9_'']*$' and ${kind} !~ '^(va_.*|hq)$' then replace(${kind}, '_', ' ') end`;
}

const NAME_FIELDS = new Set(["name", "display_name", "organization_name", "effective_name"]);

const is_plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;

function shown_value(field: string, value: unknown): unknown {
  if (Array.isArray(value)) return value.map(item => shown_value(field, item));
  if (is_plain(value)) return shown_entry(value);
  if (typeof value === "string" && NAME_FIELDS.has(field)) return shown_name(value);
  return shown_text(value);
}

/** The same entry with nothing in it that can't be shown, at any depth. The row itself is never changed. */
export function shown_entry<T extends object>(row: T): T {
  return Object.fromEntries(Object.entries(row).map(([field, value]) => [field, shown_value(field, value)])) as T;
}

/** Help a person saved to a case, under the name our own list gave it. */
export function shown_saved_help<T extends object>(row: T): T {
  const { resource_name } = row as { resource_name?: unknown };
  return typeof resource_name === "string" ? { ...row, resource_name: shown_name(resource_name) } : row;
}
