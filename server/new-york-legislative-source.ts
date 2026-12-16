/**
 * New York print identity.
 *
 * The Docket stores New York versions under the Assembly bill page, with the
 * print named only in the URL fragment:
 *   https://assembly.state.ny.us/leg/?bn=A07215&term=2025&...&Text=Y#A07215B
 * A fragment is never sent to the server, so every print of a bill fetched
 * the same page: the latest print, wrapped in the page's summary, actions,
 * votes and memo. Live check 2026-12-15: 88 New York bills store one text
 * under two or more print labels (A07215, A07215A and A07215B all hold the
 * B print).
 *
 * The New York Senate's Open Legislation service publishes each print of a
 * bill, from either house, as its own PDF:
 *   https://legislation.nysenate.gov/pdf/bills/2025/A7215B
 * (pattern pinned in rosetta tests/acceptance/states/lane_b_sources.json for
 * S9009C, fetched 2026-11-27). This module derives that per-print URL from
 * the stored URL and checks that the fetched print names the expected print.
 */

const NEW_YORK_ASSEMBLY_HOSTS = new Set([
  "assembly.state.ny.us",
  "www.assembly.state.ny.us",
  "nyassembly.gov",
  "www.nyassembly.gov",
]);

export const NEW_YORK_PRINT_PDF_HOST = "legislation.nysenate.gov";

export type new_york_print = {
  chamber: "A" | "S";
  number: string;
  amendment_letter: string;
  term: string;
  print_id: string;
  pdf_url: string;
};

/**
 * Returns the print the stored URL names, or null when the URL is not a New
 * York Assembly bill page or does not name one exact print. Never guesses:
 * the fragment must name the same bill as the bn parameter.
 */
export function new_york_print_from_source_url(source_url: string): new_york_print | null {
  let parsed: URL;
  try {
    parsed = new URL(source_url);
  } catch {
    return null;
  }
  if (!NEW_YORK_ASSEMBLY_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  const bill = /^([AS])0*([1-9][0-9]*)$/.exec(
    (parsed.searchParams.get("bn") ?? "").trim().toUpperCase(),
  );
  const term = (parsed.searchParams.get("term") ?? "").trim();
  const fragment = /^([AS])0*([1-9][0-9]*)([A-Z]?)$/.exec(
    parsed.hash.replace(/^#/, "").trim().toUpperCase(),
  );
  if (!bill || !fragment || !/^\d{4}$/.test(term)) return null;
  if (bill[1] !== fragment[1] || bill[2] !== fragment[2]) return null;

  const chamber = bill[1] as "A" | "S";
  const number = bill[2];
  const amendment_letter = fragment[3];
  const print_id = `${chamber}${number}${amendment_letter}`;
  return {
    chamber,
    number,
    amendment_letter,
    term,
    print_id,
    pdf_url: `https://${NEW_YORK_PRINT_PDF_HOST}/pdf/bills/${term}/${print_id}`,
  };
}

/**
 * A one-house print names itself in two places:
 * - the running head of page 2 onward, "A. 7215--B 2";
 * - the first-page header: the bare designation on its own line under
 *   "STATE OF NEW YORK" ("7215--B", or "7215" for the original print),
 *   followed by its house ("IN ASSEMBLY" / "IN SENATE").
 * A one-page print has no running head, so only its header names it
 * (S5053, A212, S40-C: the first live batch, 2026-12-16).
 * Same-as bills carry both houses in the header ("S. 9009--C   A. 10009--C");
 * only this print's chamber is read.
 * Throws legislative_version_print_identity_mismatch:<expected>:<found>.
 */
export function assert_new_york_print_identity(text: string, print: new_york_print): void {
  const pattern = new RegExp(
    `(?:^|[^0-9A-Za-z])${print.chamber}\\.\\s+${print.number}(?:--([A-Z]))?(?![0-9])`,
  );
  const match = pattern.exec(text);
  const expected = print.amendment_letter
    ? `${print.chamber}. ${print.number}--${print.amendment_letter}`
    : `${print.chamber}. ${print.number}`;
  const found_letter_or_null = match
    ? match[1] ?? ""
    : new_york_one_house_header_letter(text, print);
  if (found_letter_or_null === null) {
    throw new Error(`legislative_version_print_identity_mismatch:${expected}:none`);
  }
  const found_letter = found_letter_or_null;
  if (found_letter !== print.amendment_letter) {
    const found = found_letter
      ? `${print.chamber}. ${print.number}--${found_letter}`
      : `${print.chamber}. ${print.number}`;
    throw new Error(`legislative_version_print_identity_mismatch:${expected}:${found}`);
  }
}

const NEW_YORK_HEADER_LINES = 12;

/**
 * Reads the first-page header of a one-house print. Returns the amendment
 * letter ("" for the original print) when the header names this bill in this
 * print's house, otherwise null. The designation line must be the bare
 * number with no leading zeros (so 5053 never matches 50530), and the house
 * line must name this print's chamber.
 */
function new_york_one_house_header_letter(text: string, print: new_york_print): string | null {
  const lines = text.split(/\r?\n/, 40).map(line => line.trim()).filter(Boolean);
  if (lines[0] !== "STATE OF NEW YORK") return null;
  const header = lines.slice(0, NEW_YORK_HEADER_LINES);
  const number = String(Number(print.number));
  const designation = header
    .map(line => /^(\d+)(?:--([A-Z]))?$/.exec(line))
    .find(found => found !== null);
  if (!designation || designation[1] !== number) return null;
  const house = print.chamber === "A" ? "ASSEMBLY" : "SENATE";
  const house_line = header.find(line => /^IN\s+(ASSEMBLY|SENATE)\b/.test(line));
  if (!house_line || !new RegExp(`^IN\\s+${house}\\b`).test(house_line)) return null;
  return designation[2] ?? "";
}
