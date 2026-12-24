/**
 * Some imported Washington entries give the child abuse line as 800-363-4276.
 * The state gives 866-363-4276: https://dcyf.wa.gov/safety/report-abuse, read
 * 2026-12-24. Until those rows are repaired, the number is put right as an
 * agency entry is read. Only our own reference entries pass through here:
 * never a case, a document, a quote, a letter or anything a person wrote.
 *
 * TEMPORARY: once the stored rows are repaired, remove this file, its test and
 * its uses in agency-metrics.ts and world-index-bounded.ts.
 */
const WASHINGTON_CHILD_LINE = /(?<!\d)800([\s.()-]{0,3})(363[\s.-]{0,3}4276|END[\s.-]{0,3}HARM)(?![A-Za-z0-9])/gi;

const TEXT_FIELDS = ["display_name", "name", "organization_name", "phone", "description"] as const;

/** The same entry with the number put right. The row itself is never changed. */
export function correct_reference_entry<T extends object>(row: T): T {
  const entry = row as Record<string, unknown>;
  const place = String(entry.state_code ?? entry.jurisdiction_code ?? entry.jurisdiction ?? "").trim().toUpperCase();
  if (place !== "WA") return row;
  const corrected: Record<string, unknown> = { ...entry };
  for (const field of TEXT_FIELDS) {
    const text = entry[field];
    if (typeof text === "string") corrected[field] = text.replace(WASHINGTON_CHILD_LINE, (_all, gap: string, rest: string) => `866${gap}${rest}`);
  }
  return corrected as T;
}
