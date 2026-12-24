/**
 * Public records laws someone has read at the source, with the page and date.
 *
 * A records request names a law and says how many days the agency has. The
 * stored table (foia_statutes) came from one national summary, so a letter is
 * only written under a law listed here. To add a state: read its own law, then
 * add one entry.
 */
export interface checked_records_law {
  /** Two-letter state code, or "US" for the federal act. */
  state_code: string;
  law_name: string;
  citation: string;
  response_days: number;
  response_days_unit: "business_days" | "calendar_days";
  /** What the letter says about fees: only what this law itself provides. */
  fee_paragraph: string;
  /** The words for asking that fees be waived, where this law has a test for it. */
  waiver_paragraph: string | null;
  /** How the letter addresses the person who handles requests. */
  officer: string;
  source_url: string;
  checked_on: string;
}

export const CHECKED_RECORDS_LAWS: readonly checked_records_law[] = [
  {
    // RCW 42.56.020: "This chapter may be known and cited as the public records act."
    // RCW 42.56.520(1): "Within five business days of receiving a public record request, an agency ... must respond".
    state_code: "WA",
    law_name: "Washington Public Records Act",
    citation: "chapter 42.56 RCW",
    response_days: 5,
    response_days_unit: "business_days",
    // RCW 42.56.120(2)(f): "A requestor may ask an agency to provide, and if requested an agency shall provide, a summary
    // of the applicable charges before any copies are made and the requestor may revise the request".
    fee_paragraph: "Under RCW 42.56.120(2)(f), please send me a summary of any charges before you make copies, so I can change this request if I need to.",
    waiver_paragraph: null,
    officer: "Public Records Officer",
    source_url: "https://app.leg.wa.gov/RCW/default.aspx?cite=42.56.520",
    checked_on: "2026-12-24",
  },
  {
    // (a)(6)(A)(i): "determine within 20 days (excepting Saturdays, Sundays, and legal public holidays)".
    state_code: "US",
    law_name: "Freedom of Information Act",
    citation: "5 U.S.C. § 552",
    response_days: 20,
    response_days_unit: "business_days",
    fee_paragraph: "If there are any fees for this request, please tell me the estimated cost before you go ahead.",
    // (a)(4)(A)(iii) holds this test. It is a request the agency decides, and not one for records about oneself.
    waiver_paragraph: "I ask that you waive the fees for this request. I believe disclosure is in the public interest because it is likely to contribute significantly to public understanding of the operations or activities of the government, and it is not primarily in my commercial interest. If you do not grant a waiver, please tell me the estimated cost before you go ahead.",
    officer: "FOIA Officer",
    source_url: "https://www.justice.gov/oip/freedom-information-act-5-usc-552",
    checked_on: "2026-12-24",
  },
];

export function find_checked_records_law(state_code: string | null | undefined): checked_records_law | null {
  return CHECKED_RECORDS_LAWS.find(law => law.state_code === state_code) ?? null;
}
