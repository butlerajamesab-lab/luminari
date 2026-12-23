/**
 * The date a person says they have to act by.
 *
 * This only reads a date the person already wrote. It never works out a legal
 * deadline, and the person can change or clear what it finds.
 */

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

const DEADLINE_WORDS =
  /\b(?:(?:run|runs|running) out|expires?|due|deadline|last day|court date|hearing|until|must (?:respond|answer|pay|leave|move)|no later than)\b/i;

const WRITTEN_DATE = new RegExp(
  `\\b(${MONTHS.map(month => `${month.slice(0, 3)}(?:${month.slice(3)})?`).join("|")}|sept)\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`,
  "gi",
);
const NUMBER_DATE = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g;

/** YYYY-MM-DD, or null when that day doesn't exist. */
function calendar_date(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

export function is_calendar_date(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return !!match && calendar_date(Number(match[1]), Number(match[2]), Number(match[3])) === value;
}

/** Whole calendar days from `today` to `date`; negative when the date has passed. */
export function days_until(date: string, today: string): number {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}

/** Today where the person is, not in UTC. */
export function local_today(now = new Date()): string {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, "0"))
    .join("-");
}

/** With no year written, December 29 means the December 29 closest to today. */
function nearest_date(month: number, day: number, today: string): string | null {
  const year = Number(today.slice(0, 4));
  return [year - 1, year, year + 1]
    .map(candidate => calendar_date(candidate, month, day))
    .filter((date): date is string => date !== null)
    .sort((a, b) => Math.abs(days_until(a, today)) - Math.abs(days_until(b, today)))[0] ?? null;
}

function dates_in(sentence: string, today: string): string[] {
  const read = (month: number, day: number, year: string | undefined) =>
    year
      ? calendar_date(Number(year.length === 2 ? `20${year}` : year), month, day)
      : nearest_date(month, day, today);
  return [
    ...Array.from(sentence.matchAll(WRITTEN_DATE), match =>
      read(MONTHS.findIndex(month => month.startsWith(match[1].slice(0, 3).toLowerCase())) + 1, Number(match[2]), match[3])),
    ...Array.from(sentence.matchAll(NUMBER_DATE), match =>
      read(Number(match[1]), Number(match[2]), match[3])),
  ].filter((date): date is string => date !== null);
}

/** The one date the story gives as a deadline, or null when there is none or more than one. */
export function find_act_by_date(text: string, today: string): string | null {
  const dates = new Set(
    text
      .split(/(?<=[.!?])\s+|\n+/)
      .filter(sentence => DEADLINE_WORDS.test(sentence))
      .flatMap(sentence => {
        const found = new Set(dates_in(sentence, today));
        return found.size === 1 ? Array.from(found) : [];
      })
      .filter(date => days_until(date, today) >= 0),
  );
  return dates.size === 1 ? Array.from(dates)[0] : null;
}
