import { DISTRICT_OF_COLUMBIA, US_STATES, US_TERRITORIES } from "./jurisdiction-substrate";

export const US_PLACES = [...US_STATES, DISTRICT_OF_COLUMBIA, ...US_TERRITORIES];

const PLACE_NAMES: ReadonlyArray<readonly [string, string]> = [
  ...US_PLACES.map(place => [place.name.toLowerCase(), place.code] as const),
  ["washington dc", "DC"],
  ["washington, dc", "DC"],
  ["washington d.c.", "DC"],
  ["washington, d.c.", "DC"],
  ["washington state", "WA"],
  ["virgin islands", "VI"],
];
const CODE_BY_NAME = new Map(PLACE_NAMES);
const CODES = new Set<string>(US_PLACES.map(place => place.code));

const escape_pattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Longest first, so "West Virginia" is never read as "Virginia".
const NAME = [...CODE_BY_NAME.keys()].sort((a, b) => b.length - a.length).map(escape_pattern).join("|");

// A state's name inside another name: "Washington Street", "Kansas City", "Delaware County".
const PART_OF_ANOTHER_NAME = "(?!\\s+(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|place|court|city|county|university|heights|park|square|apartments)\\b)";
// "Indiana, Pennsylvania" and "California, MD" are towns; the state comes after the comma.
const TOWN_BEFORE_STATE = `(?!,\\s*(?:(?:${NAME})(?![a-z])|[a-z]{2}\\b(?=\\s*(?:\\d{5}|[.,;)]|$))))`;
const NAME_PATTERN = new RegExp(`(?<![a-z])(${NAME})(?![a-z])${PART_OF_ANOTHER_NAME}${TOWN_BEFORE_STATE}`, "gi");
const CODE_PATTERN = /(?:[a-z.]\s*,\s*|[a-z]\s+(?=[A-Z]{2}\s+\d{5}))([A-Z]{2}|[a-z]{2})(?![A-Za-z])/g;
// These count only in capitals, because they are also ordinary words or names.
const WORD_CODES = new Set(["al", "as", "co", "de", "hi", "id", "in", "la", "ma", "me", "mi", "mo", "oh", "ok", "or", "pa"]);

/**
 * The one state or territory the statements name, or null when they name none
 * or more than one. A city alone is not enough, because many states share city names.
 */
export function find_state_in_text(statements: readonly string[]): string | null {
  const found = states_in_text(statements);
  return found.size === 1 ? [...found][0] : null;
}

/** Every state or territory the statements name. */
export function states_in_text(statements: readonly string[]): Set<string> {
  const found = new Set<string>();
  for (const statement of statements) {
    const text = statement.trim();
    const whole_answer = text.replace(/[.!]$/, "");
    const whole_code = whole_answer.toUpperCase();
    // "Oh" and "me" on their own are talk, not states, and so is "OK" or "HI" however it's typed.
    const is_talk = WORD_CODES.has(whole_answer.charAt(0).toLowerCase() + whole_answer.slice(1)) || ["OK", "HI"].includes(whole_code);
    if (CODES.has(whole_code) && !is_talk) {
      found.add(whole_code);
      continue;
    }
    for (const match of text.matchAll(NAME_PATTERN)) found.add(CODE_BY_NAME.get(match[1].toLowerCase())!);
    for (const match of text.matchAll(CODE_PATTERN)) {
      const code = match[1].toUpperCase();
      if (CODES.has(code) && !WORD_CODES.has(match[1])) found.add(code);
    }
  }
  return found;
}
