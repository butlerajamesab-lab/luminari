/**
 * Some imported entries give the wrong number for reporting abuse. Until those
 * rows are repaired, the number is put right as an agency entry is read. Only
 * our own reference entries pass through here: never a case, a document, a
 * quote, a letter or anything a person wrote.
 *
 * - Washington's child abuse line is stored as 800-363-4276.
 * - The adult abuse entries of four states give that state's child line. The
 *   number is right on a child entry, so an entry has to say it is about adults
 *   before anything changes.
 *
 * TEMPORARY: once the stored rows are repaired, remove this file, its test and
 * its uses in agency-metrics.ts and world-index-bounded.ts.
 */
interface AdultAbuseLine {
  child: string;
  adult: string;
  /** The state's own page says it answers at all hours. */
  all_hours: boolean;
  source: string;
}

/** `source` is the state's own page to confirm each number on before this goes live. */
export const ADULT_ABUSE_LINES: Readonly<Record<string, AdultAbuseLine>> = {
  GA: { child: "855-422-4453", adult: "866-552-4464, then press 3", all_hours: false, source: "https://aging.georgia.gov/node/568" },
  IL: { child: "800-252-2873", adult: "866-800-1409", all_hours: true, source: "https://ilaging.illinois.gov/protectionadvocacy/abuse-reporting.html" },
  MS: { child: "800-222-8000", adult: "844-437-6282", all_hours: false, source: "https://www.mdhs.ms.gov/aging/adult-protective-services/" },
  OH: { child: "855-642-4453", adult: "855-644-6277", all_hours: false, source: "https://aps.jfs.ohio.gov/" },
};

/** The state gives 866-363-4276: https://dcyf.wa.gov/safety/report-abuse, read 2026-12-24. */
const WASHINGTON_CHILD_LINE = /(?<!\d)800([\s.()-]{0,3})(363[\s.-]{0,3}4276|END[\s.-]{0,3}HARM)(?![A-Za-z0-9])/gi;

const ABOUT_ADULTS = /\bAPS\b|\badult (?:protective|abuse|reports?)\b|child\/adult abuse/i;
const ABOUT_CHILDREN = /\bchild(?:ren)?\b|\bICWA\b|\bCPS\b|\bDCFS\b/i;
const ALL_HOURS = /\s*\([^()]*24\/7[^()]*\)|\s*—\s*24\/7(?=\s|$)|\s+24\/7(?=\s|$)/g;

function without_all_hours(line: string): string {
  return line.replace(ALL_HOURS, "").replace(/^24\/7 (\w)/, (_all, first: string) => first.toUpperCase());
}

function correct_adult_lines(text: string, state: AdultAbuseLine, entry_is_adult: boolean): string {
  const lines = text.split("\n");
  const number_at = lines.flatMap((line, index) => line.includes(state.child) ? [index] : []);
  for (const index of number_at) {
    // The office's name stands on the number's own line or up to two above it. The nearest one decides.
    const label = [lines[index], lines[index - 1], lines[index - 2]]
      .find(line => line !== undefined && (ABOUT_ADULTS.test(line) || ABOUT_CHILDREN.test(line)));
    const adult = label === undefined ? entry_is_adult : ABOUT_ADULTS.test(label);
    if (!adult) continue;
    // Said to serve both: "Child Abuse Hotline (also takes adult reports)", "child/adult abuse hotline".
    const serves_both = /child/i.test(lines[index]) && ABOUT_ADULTS.test(lines[index]);
    lines[index] = lines[index].replace(state.child, serves_both
      ? `adult abuse ${state.adult}; child abuse ${state.child}`
      : state.adult);
    if (state.all_hours) continue;
    for (let near = Math.max(0, index - 2); near <= Math.min(lines.length - 1, index + 3); near += 1) {
      const holds_another_number = near !== index && /\d{3}-\d{3}-\d{4}/.test(lines[near]);
      if (!holds_another_number) lines[near] = without_all_hours(lines[near]);
    }
  }
  return lines.join("\n");
}

const TEXT_FIELDS = ["display_name", "name", "organization_name", "phone", "description"] as const;

/** The same entry with its abuse line put right. The row itself is never changed. */
export function correct_reference_entry<T extends object>(row: T): T {
  const entry = row as Record<string, unknown>;
  const place = String(entry.state_code ?? entry.jurisdiction_code ?? entry.jurisdiction ?? "").trim().toUpperCase();
  const adult_line = Object.hasOwn(ADULT_ABUSE_LINES, place) ? ADULT_ABUSE_LINES[place] : null;
  if (!adult_line && place !== "WA") return row;
  const entry_is_adult = ABOUT_ADULTS.test(String(entry.display_name ?? entry.name ?? entry.organization_name ?? ""));
  const wrong_number = adult_line !== null && entry_is_adult && String(entry.phone ?? "").includes(adult_line.child);

  const corrected: Record<string, unknown> = { ...entry };
  for (const field of TEXT_FIELDS) {
    const text = entry[field];
    if (typeof text !== "string") continue;
    if (!adult_line) {
      corrected[field] = text.replace(WASHINGTON_CHILD_LINE, (_all, gap: string, rest: string) => `866${gap}${rest}`);
      continue;
    }
    corrected[field] = correct_adult_lines(text, adult_line, entry_is_adult);
    if (wrong_number && !adult_line.all_hours && field !== "phone") corrected[field] = without_all_hours(corrected[field] as string);
  }
  return corrected as T;
}
