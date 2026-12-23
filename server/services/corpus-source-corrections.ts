/**
 * Sentences the registry source files get wrong, with the law that says so.
 *
 * The source files are kept as received, as evidence. The import applies these
 * corrections to the fields people read and leaves raw_excerpt and the decoded
 * cells alone, so the original wording stays beside the corrected one.
 */
type source_correction = {
  id: string;
  authority: string;
  source_document: string;
  // Some sheets drop the document name and keep only the state code.
  jurisdiction_code: string;
  replacements: ReadonlyArray<readonly [string, string]>;
};

export const CORPUS_SOURCE_CORRECTIONS: ReadonlyArray<source_correction> = [
  {
    id: "new-jersey-unemployment-appeal-days",
    // The files give everyone the employer's 7 days.
    authority: "New Jersey P.L. 2022, c. 120, amending N.J.S.A. 43:21-6(b)(1): worker, 21 calendar days after mailing; employer, 7 calendar days after confirmed receipt. https://pub.njleg.gov/Bills/2022/PL22/120_.HTM",
    source_document: "luminari-new-jersey-ENRICHED-PASS3-2026",
    jurisdiction_code: "NJ",
    // Applied in order: longer sentences come before the phrases inside them.
    replacements: [
      ["UI — $875/WEEK HIGHEST IN REGISTRY, 7-DAY APPEAL: TIED SHORTEST",
        "UI — $875/WEEK HIGHEST IN REGISTRY, 21-DAY APPEAL FOR WORKERS, 7 FOR EMPLOYERS"],
      ["The 7-day appeal deadline from mailing is tied with Georgia for the shortest in the registry. This extreme contrast — highest benefit, shortest appeal window — creates a critical trap. At intake for any NJ UI denial: contact legal aid within 3 DAYS of receiving the denial.",
        "Workers have 21 calendar days from the mailing date to appeal. Employers have 7 calendar days from confirmed receipt (P.L. 2022, c. 120). At intake for any NJ UI denial: contact legal aid right away."],
      ["The 7-day appeal deadline from mailing is tied with",
        "Workers have 21 calendar days from the mailing date"],
      ["Once the 7-day window closes, appeal rights at that level are permanently forfeited.",
        "If no appeal is filed in time, the determination becomes final."],
      ["N.J.A.C. 12:17 (UI appeals — 7-day window)",
        "N.J.S.A. 43:21-6(b)(1) (UI appeals — 21 days for workers, 7 for employers)"],
      ["UI: 7-day window — TIED SHORTEST IN REGISTRY.",
        "UI: 21-day window for workers."],
      ["UI: Contact LSNJ Within 3 Days",
        "UI: Contact LSNJ Right Away"],
      ["Contact LSNJ Within 3 Days for UI",
        "Contact LSNJ Right Away for UI"],
      ["UI: 7 DAYS from mailing — tied shortest in registry. Contact LSNJ (888-576-5529) within 3 days.",
        "UI: workers have 21 calendar days from mailing. Contact LSNJ (888-576-5529) right away."],
      ["UI: 7 DAYS from mailing — tied shortest in registry.",
        "UI: workers have 21 calendar days from mailing."],
      ["UI: 7 DAYS FROM MAILING — FATAL (TIED SHORTEST)",
        "UI: 21 CALENDAR DAYS FROM MAILING FOR WORKERS — FATAL"],
      ["UI: contact within 3 days — 7-day total window",
        "UI: contact right away — 21-day window for workers"],
      ["UI: 7 DAYS — FATAL",
        "UI: 21 DAYS FOR WORKERS — FATAL"],
      ["7 DAYS FROM MAILING — FATAL (TIED SHORTEST IN REGISTRY). Contact LSNJ within 3 days.",
        "21 CALENDAR DAYS FROM MAILING FOR WORKERS, 7 FROM RECEIPT FOR EMPLOYERS — FATAL. Contact LSNJ right away."],
      ["7-day deadline — contact LSNJ in 3 days!",
        "21-day deadline for workers — contact LSNJ right away"],
      ["7-DAY APPEAL DEADLINE from mailing — contact LSNJ (888-576-5529) within 3 days of any denial",
        "21-DAY APPEAL DEADLINE for workers, from mailing — contact LSNJ (888-576-5529) right away after any denial"],
      ["UI: 7 days (TIED SHORTEST — contact LSNJ in 3 days)",
        "UI: 21 days from mailing for workers, 7 from receipt for employers"],
      ["UI 7 days (TIED SHORTEST IN REGISTRY)",
        "UI 21 days for workers, 7 for employers"],
      ["7 DAYS FROM MAILING — TIED SHORTEST IN REGISTRY",
        "21 CALENDAR DAYS FROM MAILING (workers); 7 from receipt (employers)"],
    ],
  },
];

const CORRECTED_FIELDS = ["name", "organization_name", "apply_notes", "description", "excerptForJurisdiction"] as const;

type correctable = { [field in typeof CORRECTED_FIELDS[number]]?: string | null } & { payload: Record<string, unknown> };

export function apply_source_corrections<T extends correctable>(artifact_key: string, input: T): T {
  const row = input.payload.row as Record<string, unknown> | undefined;
  const documents = [artifact_key, row?.source_document_id, row?._source_file];
  const correction = CORPUS_SOURCE_CORRECTIONS.find(({ source_document, jurisdiction_code }) =>
    row?.jurisdiction_code === jurisdiction_code
    || documents.some(value => typeof value === "string" && value.includes(source_document)));
  if (!correction) return input;

  let changed = false;
  const fix = <V>(value: V): V => {
    if (typeof value !== "string") return value;
    const fixed = correction.replacements.reduce((text, [wrong, right]) => text.replaceAll(wrong, right), value as string);
    if (fixed !== value) changed = true;
    return fixed as V;
  };

  const output = { ...input };
  for (const field of CORRECTED_FIELDS) {
    if (field in output) output[field] = fix(output[field]);
  }
  const fixed_row = row && Object.fromEntries(Object.entries(row).map(([key, value]) => [key, fix(value)]));
  if (!changed) return input;
  output.payload = {
    ...input.payload,
    ...(fixed_row ? { row: fixed_row } : {}),
    source_correction: { id: correction.id, authority: correction.authority },
  };
  return output;
}
