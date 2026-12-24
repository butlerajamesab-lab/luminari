/**
 * Sentences the registry source files get wrong, with the law that says so.
 *
 * The source files are kept as received, as evidence. The import applies these
 * corrections to the fields people read and leaves raw_excerpt and the decoded
 * cells alone, so the original wording stays beside the corrected one. A state
 * can have several entries; they apply in the order listed.
 */
type source_correction = {
  id: string;
  authority: string;
  source_document: string;
  // Some sheets drop the document name and keep only the state code.
  jurisdiction_code: string;
  // For wording that belongs to one organization, such as a phone number: many
  // sheets name neither the document nor the state, so match it in any row.
  every_document?: true;
  // Only rows that are about this organization.
  only_for?: (row_owner: row_owner) => boolean;
  replacements: ReadonlyArray<readonly [string, string]>;
};

type row_owner = { names: ReadonlyArray<string>; org_code: unknown };

const is_tenant_law_center = ({ names, org_code }: row_owner) =>
  names.some(name => name.startsWith("Tenant Law Center")) || org_code === "WAREG-078" || org_code === "WAREG-151";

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
  {
    id: "washington-civil-rights-deadlines",
    // The files give the court's 3 years to the state commission and to Seattle's office.
    authority: "RCW 49.60.230(2): complaint to the Washington State Human Rights Commission within six months, one year for housing or pregnancy discrimination. https://app.leg.wa.gov/RCW/default.aspx?cite=49.60.230. Court: three years, RCW 4.16.080(2), Antonius v. King County, No. 74759-8 (Wash. 2004). Seattle Office for Civil Rights: 1.5 years for employment, one year for housing and public places. https://seattle.gov/civilrights/complaints/file-complaint",
    source_document: "luminari-washington-ENRICHED-PASS3-2026",
    jurisdiction_code: "WA",
    replacements: [
      ["Washington Law Against Discrimination (WLAD, RCW 49.60) has a 3-year statute of limitations — the longest civil rights SOL of any state in the Luminari registry. Federal EEOC: 300 days. Most states: 180–300 days. WLAD: 3 FULL YEARS. Key features: (1) 3-year SOL for employment, housing, and public accommodation discrimination.",
        "Washington has two separate limits. A complaint to the Washington State Human Rights Commission (WSHRC) must be filed within 6 months for most cases, or 1 year for housing or pregnancy discrimination (RCW 49.60.230). A lawsuit in court under the Washington Law Against Discrimination (WLAD, RCW 49.60) has its own 3-year limit (RCW 4.16.080(2); Antonius v. King County, 2004). Federal EEOC: 300 days. Key features: (1) Covers employment, housing, and public accommodation discrimination."],
      ["It has the longest civil rights statute of limitations of any state (WLAD 3 years), one of",
        "It gives 6 months to file most discrimination complaints with the state Human Rights Commission and 3 years to sue in court, and it has one of"],
      ["WLAD 3-Year SOL · WA Paid Family Leave",
        "WLAD: 6 Months to File with WSHRC, 3 Years to Sue · WA Paid Family Leave"],
      ["WLAD 3 years · EEOC 300 days",
        "WSHRC complaint 6 months (1 year for housing or pregnancy) · WLAD lawsuit in court 3 years · EEOC 300 days"],
      ["WLAD/WSHRC: 3 years (longest in registry)",
        "WSHRC complaint: 6 months (1 year for housing or pregnancy) · WLAD lawsuit in court: 3 years"],
      ["WLAD 3-yr civil rights SOL (longest in registry)",
        "Civil rights: 6 months to file with WSHRC (1 year for housing or pregnancy), 3 years to sue in court"],
      ["3 years (WLAD — LONGEST in registry) · Seattle: 3 years SCHR",
        "WSHRC complaint: 6 months (about 180 days); housing or pregnancy, 1 year · WLAD lawsuit in court: 3 years · Seattle Office for Civil Rights: 1.5 years for employment, 1 year for housing or public places"],
      ["WLAD 3-yr SOL (longest in registry)",
        "Civil rights: 6 months to file with WSHRC (1 year for housing or pregnancy), 3 years to sue in court"],
      ["(WLAD, RCW 49.60) — 3-year SOL (LONGEST IN REGISTRY) · Seattle Municipal Code Ch. 14 (SCHR — 3-year SOL, broader protections)",
        "(WLAD, RCW 49.60) — WSHRC complaint within 6 months (1 year if pregnancy-related), lawsuit in court within 3 years · Seattle Municipal Code Ch. 14 (SCHR — complaint within 1.5 years for employment, broader protections)"],
      ["WLAD 3-YEAR SOL: Longest civil rights statute of limitations in the entire Luminari registry. Workers who missed the EEOC 300-day federal window still have up to 3 years under WLAD.",
        "TWO SEPARATE LIMITS: a WSHRC complaint must be filed within 6 months (1 year if pregnancy-related, RCW 49.60.230). A WLAD lawsuit in Superior Court has its own 3-year limit (RCW 4.16.080(2); Antonius v. King County, 2004). Workers who missed the WSHRC or EEOC window may still be able to sue in state court."],
      ["WLAD 3-YEAR CIVIL RIGHTS SOL — LONGEST IN ENTIRE REGISTRY",
        "WASHINGTON CIVIL RIGHTS: 6 MONTHS TO FILE MOST COMPLAINTS WITH WSHRC, 3 YEARS TO SUE IN COURT"],
      ["Employment Discrimination / WLAD (3-Year SOL)",
        "Employment Discrimination / WLAD (6 Months to File with WSHRC, 3 Years to Sue)"],
      ["Document Everything — WLAD 3-Year Window",
        "Document Everything — 6 Months for WSHRC, 3 Years for Court"],
      ["WLAD SOL: 3 YEARS from last discriminatory act — longest in registry.",
        "WSHRC complaint: 6 months from the last discriminatory act (1 year if pregnancy-related). WLAD lawsuit in court: 3 years."],
      ["WLAD: 3 YEARS from last discriminatory act — LONGEST IN REGISTRY",
        "WSHRC complaint: 6 MONTHS from last discriminatory act (1 year if pregnancy-related) · WLAD lawsuit in court: 3 years"],
      ["File WSHRC (Admin Route) — 3-Year SOL",
        "File WSHRC (Admin Route) — Within 6 Months"],
      ["3-year SOL. WSHRC workshares with EEOC.",
        "6 months from the last act (1 year if pregnancy-related). WSHRC workshares with EEOC."],
      ["3 YEARS from last discriminatory act",
        "6 MONTHS from last discriminatory act (1 year if pregnancy-related)"],
      ["Seattle Workers: Also File SCHR — 3-Year SOL",
        "Seattle Workers: Also File SCHR — Within 1.5 Years"],
      ["3-year SOL. Additional protected classes:",
        "1.5 years from the last act for employment. Additional protected classes:"],
      ["3 YEARS — same as WLAD; broader Seattle coverage",
        "1.5 YEARS from the last act (employment); broader Seattle coverage"],
      ["Within WLAD 3-year SOL",
        "WSHRC complaint: within 6 months · WLAD lawsuit in court: within 3 years"],
      ["WSHRC Civil Rights (WLAD 3-yr SOL)",
        "WSHRC Civil Rights (complaint: 6 months employment, 1 year housing)"],
      ["Seattle SCHR (Seattle civil rights — 3-yr)",
        "Seattle SCHR (Seattle civil rights — complaint: 1.5 years employment, 1 year housing)"],
      ["WSHRC — Employment Discrimination (WLAD 3-yr)",
        "WSHRC — Employment Discrimination (complaint within 6 months)"],
      ["Primary — WLAD (3-year SOL)",
        "Primary — WSHRC complaint (1 year)"],
      ["Primary — WLAD (3-year)",
        "Primary — WSHRC complaint (6 months)"],
      ["Employment discrimination under WLAD — 3-year SOL. Covers",
        "Employment discrimination under WLAD. Covers"],
      ["Housing discrimination under WLAD — 3-year SOL (LONGEST IN REGISTRY)",
        "Housing discrimination under WLAD"],
      ["Housing discrimination under WLAD — 3-year SOL",
        "Housing discrimination under WLAD"],
      ["hr.wa.gov — 3 YEARS from last act. WLAD private lawsuit also available (no WSHRC prerequisite). File EEOC simultaneously.",
        "hum.wa.gov — file a WSHRC complaint within 6 months of the last act (12 months if pregnancy-related). A WLAD lawsuit in Superior Court is a separate path with its own 3-year limit (RCW 4.16.080(2); Antonius v. King County, 2004), no WSHRC complaint required. File EEOC simultaneously."],
      ["hr.wa.gov — 3 YEARS from discriminatory act — STRATEGIC ADVANTAGE. File simultaneously with HUD. WLAD private Superior Court lawsuit also available (3-year SOL, no WSHRC prerequisite).",
        "hum.wa.gov — file a WSHRC housing complaint within 1 year of the discriminatory act. File simultaneously with HUD. A WLAD lawsuit in Superior Court is a separate path with its own 3-year limit (RCW 4.16.080(2); Antonius v. King County, 2004), no WSHRC complaint required."],
      ["Primary — Seattle (3-year SOL, broader)",
        "Primary — Seattle (complaint within 1 year, broader)"],
      ["Seattle housing discrimination — 3-year SOL. Adds",
        "Seattle housing discrimination. File within 1 year. Adds"],
      ["seattle.gov/civilrights — 3 YEARS. Broader than WLAD.",
        "seattle.gov/civilrights — file within 1 year. Broader than WLAD."],
      ["(WSHRC): 800-233-3247 — 3-year SOL",
        "(WSHRC): 800-233-3247 — 1-year deadline"],
      ["Seattle SCHR: 206-684-4500 — 3-year SOL",
        "Seattle SCHR: 206-684-4500 — 1-year deadline"],
      ["WSHRC: 800-233-3247 (3 years)",
        "WSHRC: 800-233-3247 (1 year)"],
      ["Seattle SCHR: 206-684-4500 (3 years)",
        "Seattle SCHR: 206-684-4500 (1 year)"],
      ["WSHRC/SCHR: 3 YEARS · HUD: 1 year",
        "WSHRC, SCHR and HUD: 1 YEAR each to file a complaint"],
      ["RCW 49.60 (WLAD) — broader protections than federal; 3-year statute of limitations",
        "RCW 49.60 (WLAD) — broader protections than federal; WA HRC complaint within 6 months, lawsuit in court within 3 years"],
      ["Olympia WA 98504 hr.wa.gov",
        "Olympia WA 98504 hum.wa.gov"],
      ["Olympia WA 98504\nhr.wa.gov",
        "Olympia WA 98504\nhum.wa.gov"],
      ["Olympia 98504 · hr.wa.gov",
        "Olympia 98504 · hum.wa.gov"],
      ["WSHRC: 800-233-3247 hr.wa.gov",
        "WSHRC: 800-233-3247 hum.wa.gov"],
      ["WSHRC: 800-233-3247\nhr.wa.gov",
        "WSHRC: 800-233-3247\nhum.wa.gov"],
    ],
  },
  {
    id: "washington-wages-and-unemployment",
    // The files give 2025 rates, two of them for the wrong city, and the unemployment maximum from an earlier year.
    authority: "Washington minimum wage: $17.13 in 2026, $17.73 from January 1, 2027. https://www.lni.wa.gov/workers-rights/wages/minimum-wage/. Seattle: $21.30, then $22.14. https://content.govdelivery.com/accounts/WASEATTLE/bulletins/42cdd03. SeaTac hospitality and transportation workers: $20.74, then $21.47; claim forms go to the City Clerk. https://www.seatacwa.gov/files/assets/seatac/v/1/finance/documents/minimumwage_2027notice.pdf. Unemployment maximum: $1,208 a week for claims opened on or after July 5, 2026. https://esd.wa.gov/node/1254. Read December 24, 2026.",
    source_document: "luminari-washington-ENRICHED-PASS3-2026",
    jurisdiction_code: "WA",
    replacements: [
      ["$16.66/hr statewide (2025) · Seattle: $20.17/hr · SeaTac: $20.17/hr",
        "$17.13/hr statewide (2026) · $17.73/hr from Jan 1, 2027 · Seattle: $21.30/hr (2026), $22.14/hr from Jan 1, 2027 · SeaTac hospitality and transportation workers: $20.74/hr (2026), $21.47/hr from Jan 1, 2027"],
      ["WA minimum wage: $16.66/hr statewide (2025) · Seattle: $20.17/hr.",
        "WA minimum wage: $17.13/hr statewide (2026), $17.73/hr from Jan 1, 2027 · Seattle: $21.30/hr (2026), $22.14/hr from Jan 1, 2027."],
      ["WA minimum wage: $16.66/hr",
        "WA minimum wage: $17.13/hr"],
      ["State floor: $16.66/hr. Seattle: $20.17/hr.",
        "State floor: $17.13/hr ($17.73/hr from Jan 1, 2027). Seattle: $21.30/hr ($22.14/hr from Jan 1, 2027)."],
      ["WMWA minimum wage ($16.66)",
        "WMWA minimum wage ($17.13 in 2026, $17.73 from Jan 1, 2027)"],
      ["WMWA minimum wage ($17.13 in 2026)",
        "WMWA minimum wage ($17.13 in 2026, $17.73 from Jan 1, 2027)"],
      ["Seattle minimum wage ($20.17)",
        "Seattle minimum wage ($21.30 in 2026, $22.14 from Jan 1, 2027)"],
      ["($16.66/hr statewide, $20.17 in Seattle)",
        "($17.13/hr statewide and $21.30 in Seattle in 2026; $17.73 and $22.14 from Jan 1, 2027)"],
      ["Seattle minimum wage: $20.17/hr (2025) for large employers — significantly above the state $16.66 floor.",
        "Seattle minimum wage: $21.30/hr (2026), $22.14/hr from Jan 1, 2027 — above the state floor of $17.13 ($17.73 from Jan 1, 2027)."],
      ["SeaTac minimum wage: $20.17/hr",
        "SeaTac minimum wage for hospitality and transportation workers: $20.74/hr (2026), $21.47/hr from Jan 1, 2027"],
      ["$21.47/hr from Jan 1, 2027 — file with King County OLS (206-477-7600).",
        "$21.47/hr from Jan 1, 2027 — file a claim form with the SeaTac City Clerk, 4800 S 188th St, SeaTac WA 98188."],
      ["SEATTLE MINIMUM WAGE $20.17/HR",
        "SEATTLE MINIMUM WAGE $21.30/HR, $22.14 FROM JAN 1, 2027"],
      ["Seattle $20.17 min wage",
        "Seattle min wage $21.30 ($22.14 from Jan 1, 2027)"],
      ["Seattle $20.17 minimum wage",
        "Seattle minimum wage $21.30 ($22.14 from Jan 1, 2027)"],
      ["Seattle minimum wage: $20.17/hr.",
        "Seattle minimum wage: $21.30/hr (2026), $22.14/hr from Jan 1, 2027."],
      ["$1,019/week · 26 weeks (among highest in registry)",
        "$1,208/week for claims opened since July 5, 2026 · up to 26 weeks"],
      ["up to $1,019/week, 26 weeks.",
        "up to $1,208/week for claims opened since July 5, 2026, for up to 26 weeks."],
    ],
  },
  {
    id: "washington-source-line",
    // hr.wa.gov is the state's own human resources site, not the Human Rights Commission.
    authority: "Washington State Human Rights Commission: https://www.hum.wa.gov/employment. Read December 24, 2026.",
    source_document: "luminari-washington-ENRICHED-PASS3-2026",
    jurisdiction_code: "WA",
    replacements: [
      ["June 2026 — app.leg.wa.gov, washingtonconnection.org, lni.wa.gov, hr.wa.gov, esd.wa.gov, insurance.wa.gov, eeoc.gov, dol.gov",
        "June 2026 — app.leg.wa.gov, washingtonconnection.org, lni.wa.gov, esd.wa.gov, insurance.wa.gov, eeoc.gov, dol.gov · December 24, 2026 — hum.wa.gov, app.leg.wa.gov, seattle.gov (civil rights deadlines); lni.wa.gov, esd.wa.gov (wages, unemployment)"],
      // Every other place the file names this site, it is the Commission's address.
      ["hr.wa.gov", "hum.wa.gov"],
    ],
  },
  {
    id: "washington-questionnaire",
    // Follows washington-civil-rights-deadlines: it adds to the wording that entry writes.
    authority: "Washington State Human Rights Commission: sending the questionnaire does not preserve filing rights; the charge must be drafted and signed within the limit. https://www.hum.wa.gov/employment, https://www.hum.wa.gov/fair-housing. Read December 24, 2026.",
    source_document: "luminari-washington-ENRICHED-PASS3-2026",
    jurisdiction_code: "WA",
    replacements: [
      ["6 months from the last act (1 year if pregnancy-related). WSHRC workshares",
        "6 months from the last act (1 year if pregnancy-related). Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out. WSHRC workshares"],
      ["file a WSHRC complaint within 6 months of the last act (12 months if pregnancy-related).",
        "file a WSHRC complaint within 6 months of the last act (12 months if pregnancy-related). Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out."],
      ["a WSHRC complaint must be filed within 6 months (1 year if pregnancy-related, RCW 49.60.230).",
        "a WSHRC complaint must be filed within 6 months (1 year if pregnancy-related, RCW 49.60.230). Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out."],
      ["(WSHRC) must be filed within 6 months for most cases, or 1 year for housing or pregnancy discrimination (RCW 49.60.230).",
        "(WSHRC) must be filed within 6 months for most cases, or 1 year for housing or pregnancy discrimination (RCW 49.60.230). Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out."],
      ["file a WSHRC housing complaint within 1 year of the discriminatory act.",
        "file a WSHRC housing complaint within 1 year of the discriminatory act. Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out."],
      ["WA State Human Rights Commission (WSHRC): 800-233-3247 — 1-year deadline",
        "WA State Human Rights Commission (WSHRC): 800-233-3247 — 1-year deadline. Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out."],
    ],
  },
  {
    id: "washington-tenant-law-center-phone",
    // The files give it the Housing Justice Project's old number. Comes before the entry that corrects that number.
    authority: "Tenant Law Center, Catholic Community Services: https://ccsww.org/services/tenant-law-center/. Read December 24, 2026.",
    source_document: "luminari-washington-ENRICHED-PASS3-2026",
    jurisdiction_code: "WA",
    every_document: true,
    only_for: is_tenant_law_center,
    replacements: [["206-267-7090", "206-580-0762"]],
  },
  {
    id: "washington-legal-help-phones",
    authority: "Each organization's own page, read December 24, 2026. Housing Justice Project: https://www.kcba.org/About-KCBA/Contact-Us. Columbia Legal Services, Seattle and Yakima: https://columbialegal.org/about/. Benefits Law Center: https://benefitslawcenter.org/contact-blc/. Seattle Office of Police Accountability: https://www.seattle.gov/opa/about-us/contact-us.",
    source_document: "luminari-washington-ENRICHED-PASS3-2026",
    jurisdiction_code: "WA",
    every_document: true,
    replacements: [
      ["206-267-7090", "206-267-7100"],
      ["206-464-5933", "206-464-5911"],
      ["509-865-5200", "509-575-5593"],
      ["206-408-4274", "206-686-7252"],
      ["206-233-5030", "206-684-8797"],
    ],
  },
];

const CORRECTED_FIELDS = ["name", "organization_name", "phone", "website_url", "address", "eligibility_summary", "apply_notes", "description", "excerptForJurisdiction"] as const;

type correctable = { [field in typeof CORRECTED_FIELDS[number]]?: string | null } & { payload: Record<string, unknown> };

export function apply_source_corrections<T extends correctable>(artifact_key: string, input: T): T {
  const row = input.payload.row as Record<string, unknown> | undefined;
  const documents = [artifact_key, row?.source_document_id, row?._source_file];
  const owner: row_owner = {
    names: [input.name, row?.program_name, row?.org_name].filter((value): value is string => typeof value === "string"),
    org_code: row?.org_code,
  };
  const corrections = CORPUS_SOURCE_CORRECTIONS.filter(({ source_document, jurisdiction_code, every_document, only_for }) =>
    (every_document
      || row?.jurisdiction_code === jurisdiction_code
      || documents.some(value => typeof value === "string" && value.includes(source_document)))
    && (!only_for || only_for(owner)));
  if (!corrections.length) return input;

  const applied = new Set<source_correction>();
  const fix = <V>(value: V): V => {
    if (typeof value !== "string") return value;
    let text: string = value;
    for (const correction of corrections) {
      const fixed = correction.replacements.reduce((current, [wrong, right]) => current.replaceAll(wrong, right), text);
      if (fixed !== text) applied.add(correction);
      text = fixed;
    }
    return text as V;
  };

  const output = { ...input };
  for (const field of CORRECTED_FIELDS) {
    if (field in output) output[field] = fix(output[field]);
  }
  const fixed_row = row && Object.fromEntries(Object.entries(row).map(([key, value]) => [key, fix(value)]));
  if (!applied.size) return input;
  output.payload = {
    ...input.payload,
    ...(fixed_row ? { row: fixed_row } : {}),
    source_corrections: [...applied].map(({ id, authority }) => ({ id, authority })),
  };
  return output;
}
