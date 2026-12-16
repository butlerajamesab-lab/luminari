/**
 * Name of one bill print in Rosetta's source_document.
 *
 * Every print of a bill used to be named "<bill>: <type> — <bill title>",
 * with the bill title taken when the print was registered. A bill with six
 * prints then showed the same title on all six (Minnesota HF1082: every
 * engrossment carried the fifth engrossment's title) and same-type prints
 * ("Engrossed", "Engrossed", ...) could not be told apart.
 *
 * LegiScan gives each print its own sequence, type and date, but no title of
 * its own. So the print is named by those, and the bill title is labelled as
 * the bill's title on file, not as this print's.
 */

// LegiScan's own "no date" values for a print (texts[].date).
const LEGISCAN_NO_DATE_VALUES = new Set(["0000-00-00", "1969-12-31"]);

export type print_name_parts = {
  source_bill_number: string;
  provider_sequence: number | string | null;
  provider_document_type: string | null;
  provider_date: string | null;
  source_bill_title: string | null;
};

export function print_reference_date(value: string | null | undefined): string | null {
  const date = String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (LEGISCAN_NO_DATE_VALUES.has(date)) return null;
  return date;
}

export function rosetta_print_document_name(parts: print_name_parts): string {
  const bill = parts.source_bill_number.trim();
  if (!bill) throw new Error("rosetta_print_document_name_bill_number_missing");
  const sequence = Number(parts.provider_sequence);
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error("rosetta_print_document_name_sequence_invalid");
  }
  const print = [
    `print ${sequence}`,
    parts.provider_document_type?.trim() || null,
    print_reference_date(parts.provider_date),
  ].filter(Boolean).join(", ");
  const title = parts.source_bill_title?.trim() || "Untitled bill";
  return `${bill}: ${print} — bill title on file: ${title}`;
}
