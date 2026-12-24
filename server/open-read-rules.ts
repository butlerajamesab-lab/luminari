/**
 * Reads a database migration and says what it would open to people who hold only
 * their own key, or none. Used by a test, so a table is opened on purpose or not at all.
 *
 * It reads one file at a time and doesn't run it. A person still has to look at a function
 * that runs with its owner's rights, and at one role being given to another.
 */
const PEOPLE = /\b(?:anon|authenticated|public)\b/i;
const NAME = String.raw`((?:"[^"]+"|[\w%$]+)(?:\s*\.\s*(?:"[^"]+"|[\w%$]+))?)`;
const ROLES = "(?:current_user|session_user|current_role|user)";
const CAST = String.raw`(?:\s*::\s*\w+)?`;
/** The signed-in person: their id, or the id or email in their sign-in. */
const PERSON = new RegExp(String.raw`^(?:auth\s*\.\s*uid\s*\(\s*\)|auth\s*\.\s*jwt\s*\(\s*\)\s*->>\s*'+(?:sub|email)'+)${CAST}$`, "i");
const COLUMN = new RegExp(String.raw`^(?!(?:true|false|null|${ROLES})\b)(?:(?:"[^"]+"|[a-z_]\w*)\s*\.\s*)*(?:"[^"]+"|[a-z_]\w*)${CAST}$`, "i");

export type Opening = { table: string; why: string };

/** The words of the migration without its comments. Text in quotes is kept, because a rule can be built inside it. */
function without_comments(sql: string): string {
  return sql.replace(/"[^"\n]*"|'[^'\n]*'|\/\*[\s\S]*?\*\/|--[^\n]*/g, found => (/^["']/.test(found) ? found : " "));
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

/** Takes off brackets that go around the whole text. */
function without_outer_brackets(text: string): string {
  let inside = text.trim();
  while (inside.startsWith("(") && in_brackets(inside, 0).length === inside.length - 2) inside = inside.slice(1, -1).trim();
  return inside;
}

/** Splits at a word or sign that isn't inside brackets. */
function split_outside_brackets(text: string, at: RegExp): string[] {
  const parts = [""];
  let depth = 0;
  for (const piece of text.split(/([()])/)) {
    if (piece === "(") depth += 1;
    if (piece === ")") depth -= 1;
    const [first, ...more] = depth === 0 && piece !== ")" ? piece.split(at) : [piece];
    parts[parts.length - 1] += first;
    parts.push(...more);
  }
  return parts;
}

/** One side of a comparison, without its brackets, its cast or the "select" that only saves work. */
function one_side(text: string): string {
  const [, inside, cast] = /^(\([\s\S]*\))(\s*::\s*\w+)?$/.exec(text.trim()) ?? [];
  if (!inside) return text.trim();
  const plain = without_outer_brackets(inside);
  if (plain.startsWith("(") || plain === inside) return text.trim();
  return one_side(plain.replace(/^select\s+/i, "").replace(/\s+as\s+\w+$/i, "")) + (cast ?? "");
}

/**
 * Whether a rule holds a person to their own rows: the person is compared with a column,
 * and nothing beside that comparison can let another row in.
 */
export function holds_to_own_rows(condition: string): boolean {
  const text = without_outer_brackets(condition.replace(/'(?:[^']|'')*'/g, words => (/^'+\w*'+$/.test(words) ? words : "''")));
  if (split_outside_brackets(text, /\bor\b/i).length > 1 || /\bcase\b/i.test(text)) return false;
  const parts = split_outside_brackets(text, /\band\b/i);
  if (parts.length > 1) return parts.some(holds_to_own_rows);
  const sides = split_outside_brackets(text, /(?<![<>!=])=(?![=>])/).map(one_side);
  if (sides.length !== 2) return false;
  const [left, right] = sides;
  return (PERSON.test(left) && COLUMN.test(right)) || (PERSON.test(right) && COLUMN.test(left));
}

const FILLED_IN = "The table's name is filled in while it runs, so nobody can check it. Write each table out.";

/** What a migration opens, leaving out the tables already named as public reference. */
export function find_openings(migration: string, named: Readonly<Record<string, string>>): Opening[] {
  const sql = without_comments(migration);
  const openings: Opening[] = [];
  const own_rows_only = new Set<string>();
  const rules_on = new Set(
    Array.from(
      sql.matchAll(new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}\s+enable\s+row\s+level\s+security`, "gi")),
      ([, table]) => plain_name(table),
    ),
  );
  const add = (written: string, why: string) => {
    const table = plain_name(written);
    if (/[%$]/.test(table)) openings.push({ table, why: FILLED_IN });
    else if (table === "public") return; // The name is joined on after "public.", which is looked for below.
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
    if (allowed.length > 0 && allowed.every(condition => is_closed(condition) || holds_to_own_rows(condition))) {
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
      const name = plain_name(table.trim());
      if (!own_rows_only.has(name)) add(table.trim(), "This lets people reach the table or view, and the migration has no rule holding them to their own rows.");
      else if (!rules_on.has(name)) add(table.trim(), "A rule does nothing until row level security is on. Turn it on in the same migration.");
    }
  }

  // A name joined on as it runs: 'create policy p on ' || t
  for (const [, words] of sql.matchAll(/'([^']*\b(?:policy|grant|alter\s+table)\b[^']*)'\s*\|\|/gi)) {
    if (/\b(?:on|table|only|exists)\s+(?:public\s*\.\s*)?"?$/i.test(words)) {
      openings.push({ table: "a table named as it runs", why: FILLED_IN });
    }
  }
  return openings;
}
