/**
 * The one check for whether a stored value can be dialed. Some stored phones
 * hold a stray number such as 52644, two numbers in one field, or words, so a
 * call link is made only from what this finds.
 */
export interface PhoneLink {
  /** The number as it is written in the value. */
  text: string;
  /** tel: or sms: */
  href: string;
  /** Where the number starts and ends in the value. */
  start: number;
  end: number;
  /** A line for a text telephone, so never the first choice for a voice call. */
  is_tty: boolean;
}

const GAP = String.raw`[\s.*\-\u2010-\u2015]{0,3}`;
const AREA = String.raw`(?:\+?1${GAP})?(?:\([2-9]\d{2}\)|[2-9]\d{2})`;
const EXTENSION = String.raw`(?:,?\s*(?:ext(?:ension)?\.?|x|#)\s*(\d{1,6})(?!\d))?`;
const PHONE_PATTERN = new RegExp([
  // 206-555-0100, (206) 555-0100, +1 206 555 0100, each with or without an extension
  String.raw`(?<![\d-])(${AREA}${GAP}[2-9]\d{2}${GAP}\d{4})(?!\d)${EXTENSION}`,
  // 800-325-AHFA, 1-800-MEDICARE
  String.raw`(?<![\d-])((?:1-)?[2-9]\d{2}-[2-9]\d{2}-[A-Z]{4}|(?:1-)?8\d{2}-(?=[\dA-Z-]*[A-Z]{3})(?:[\dA-Z]-?){6,}[\dA-Z])(?![\dA-Za-z])`,
  // +49 6371 9464 8201
  String.raw`(\+[2-9](?:[\s().-]{0,2}\d){9,14})(?!\d)`,
  // "Text HOME to 741741"
  String.raw`(?<=\b[Tt]ext(?:\s+"?\w+"?\s+to)?\s+)(\d{5,6})(?![\d-])`,
  // 211 or 2-1-1
  String.raw`(?<![\w.-])(211|2-1-1|311|3-1-1|511|5-1-1|711|7-1-1|811|8-1-1|911|9-1-1|988|9-8-8)(?![\w-]|\.\w)`,
].join("|"), "g");

const LETTER_KEYS = ["ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ"];
const to_digits = (text: string) => text
  .replace(/[A-Z]/g, letter => String(LETTER_KEYS.findIndex(key => key.includes(letter)) + 2))
  .replace(/\D/g, "");

/** An American number as +1 and ten digits, or null for a filler such as 225-111-1111. */
function national_number(text: string): string | null {
  const digits = to_digits(text).replace(/^1/, "").slice(0, 10);
  return digits.length === 10 && !/^(?:...)?(\d)\1{6,}$/.test(digits) ? `+1${digits}` : null;
}

/** Every number in the value a person can call or text. Fax numbers are left out. */
export function find_phone_numbers(value: string | null | undefined): PhoneLink[] {
  const links: PhoneLink[] = [];
  let label_start = 0;
  for (const match of (value ?? "").matchAll(PHONE_PATTERN)) {
    const [text, plain, extension, lettered, abroad, text_line, short] = match;
    const label = match.input.slice(label_start, match.index);
    const end = match.index + text.length;
    label_start = end;
    const american = plain ?? lettered;
    const number = american ? national_number(american)
      : abroad ? `+${abroad.replace(/\D/g, "")}`
        : (text_line ?? short).replace(/\D/g, "");
    if (!number || /\bfax\b[^|·│;]*$/i.test(label)) continue;
    links.push({
      text, start: match.index, end,
      href: text_line ? `sms:${number}` : `tel:${number}${extension ? `,${extension}` : ""}`,
      is_tty: /\b(?:tty|tdd)\b[^|·│;]*$/i.test(label),
    });
  }
  return links;
}

/** The number a single "Call" button should dial, or null when there is none. */
export function main_phone_number(value: string | null | undefined): PhoneLink | null {
  const calls = find_phone_numbers(value).filter(link => link.href.startsWith("tel:"));
  return calls.find(link => !link.is_tty) ?? calls[0] ?? null;
}

/** An address line as stored, or null when it is only a stray number. */
export function street_address(value: string | null | undefined): string | null {
  return value && /[a-z]/i.test(value) ? value : null;
}
