/**
 * Reads a database migration and says what it would open to people who hold only
 * their own key, or none. Used by a test, so a table is opened on purpose or not at all.
 */
const PEOPLE = /\b(?:anon|authenticated|public)\b/i;
const NAME = String.raw`((?:"[^"]+"|[\w%$]+)(?:\s*\.\s*(?:"[^"]+"|[\w%$]+))?)`;
/** The rule holds a person to their own rows. */
const OWN_ROWS = /\bauth\s*\.\s*(?:uid|jwt)\s*\(/i;

export type Opening = { table: string; why: string };

/** The words of the migration without its comments. Text in quotes is kept, because a rule can be built inside it. */
function without_comments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
}

function plain_name(written: string): string {
  const name = written.replace(/"/g, "").replace(/\s+/g, "").toLowerCase();
  return name.startsWith("public.") ? name.slice("public.".length) : name;
}

/** The text in the brackets that start here, however many are inside them. */
function in_brackets(text: string, start: number): string {
  let depth = 0;
  for (let at = start; at < text.length; at += 1) {
    if (text[at] === "(") depth += 1;
    if (text[at] === ")" && --depth === 0) return text.slice(start + 1, at);
  }
  return text.slice(start + 1);
}

/** Each condition of a rule: what may be read, and what may be written. */
function conditions(rule: string): string[] {
  return Array.from(rule.matchAll(/\b(?:using|with\s+check)\s*\(/gi), found => in_brackets(rule, found.index + found[0].length - 1));
}

const is_closed = (condition: string) => /^[\s(]*false[\s)]*$/i.test(condition);

/** What a migration opens, leaving out the tables already named as public reference. */
export function find_openings(migration: string, named: Readonly<Record<string, string>>): Opening[] {
  const sql = without_comments(migration);
  const openings: Opening[] = [];
  const own_rows_only = new Set<string>();
  const add = (written: string, why: string) => {
    const table = plain_name(written);
    if (/[%$]/.test(table)) openings.push({ table, why: "The table's name is filled in while it runs, so nobody can check it. Write each table out." });
    else if (!Object.hasOwn(named, table)) openings.push({ table, why });
  };

  for (const found of sql.matchAll(new RegExp(String.raw`\b(create|alter)\s+policy\s+(?:"[^"]+"|[\w%$]+)\s+on\s+(?:table\s+)?${NAME}([^;]*)`, "gi"))) {
    const [, verb, table, rest] = found;
    const before_conditions = rest.split(/\b(?:using|with\s+check)\s*\(/i)[0];
    const roles = /\bto\s+([\s\S]*)$/i.exec(before_conditions)?.[1];
    // A new rule that names nobody is for everybody. A changed one that names nobody keeps the roles it had.
    if (roles && !PEOPLE.test(roles)) continue;
    const allowed = conditions(rest);
    if (verb.toLowerCase() === "alter" && allowed.length === 0 && !roles) continue;
    if (/\bas\s+restrictive\b/i.test(before_conditions)) continue;
    if (allowed.length > 0 && allowed.every(condition => is_closed(condition) || OWN_ROWS.test(condition))) {
      own_rows_only.add(plain_name(table));
      continue;
    }
    add(table, "This rule lets people read or change rows that aren't their own.");
  }

  for (const [, table] of sql.matchAll(new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}\s+disable\s+row\s+level\s+security`, "gi"))) {
    add(table, "This turns off the rules that decide who may read each row.");
  }

  for (const [, granted, on, to] of sql.matchAll(/\bgrant\s+([\w\s,()"]+?)\s+on\s+([^;]+?)\s+to\s+([^;]+)/gi)) {
    if (!PEOPLE.test(to) || !/\b(?:select|insert|update|delete|truncate|all)\b/i.test(granted)) continue;
    if (/^(?:function|all\s+functions|procedure|routine|all\s+routines|schema|sequence|all\s+sequences|sequences|functions|type|language)\b/i.test(on.trim())) continue;
    if (/^(?:all\s+tables|tables)\b/i.test(on.trim())) {
      openings.push({ table: "every table", why: "This lets people reach every table at once. Name the ones that are meant." });
      continue;
    }
    for (const table of on.replace(/^\s*table\s+/i, "").split(",")) {
      if (!own_rows_only.has(plain_name(table.trim()))) add(table.trim(), "This lets people reach the table or view, and the migration has no rule holding them to their own rows.");
    }
  }
  return openings;
}
