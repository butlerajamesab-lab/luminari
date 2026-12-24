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
      // "TTY 800-555-0100 / 800-555-0101" is two lines for a text telephone.
      is_tty: /\b(?:tty|tdd)\b[^|·│;]*$/i.test(label) || (/^\s*\/\s*$/.test(label) && links.at(-1)?.is_tty === true && links.at(-1)?.end === match.index - label.length),
    });
  }
  return links;
}

/** The number a single "Call" button should dial, or null when there is none. */
export function main_phone_number(value: string | null | undefined): PhoneLink | null {
  const calls = find_phone_numbers(value).filter(link => link.href.startsWith("tel:"));
  return calls.find(link => !link.is_tty) ?? calls[0] ?? null;
}

export interface PhoneChoice {
  /** The number as it is written, with "/4" when a second line is written that way. */
  text: string;
  href: string;
  /** The field's own words for this number, or null when it has none. Never a guess. */
  label: string | null;
}

/** Named in the field itself as a line for an emergency. */
const CRISIS_WORDS = /(?<!\bnon[- ])\b(?:hot\s?line|crisis|lifeline)s?\b/i;

/** A web or email address standing alone is where to read more, never what a number is for. */
const ADDRESS = /(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|(?<![\w.-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:gov|org|com|net|edu|us|info)(?:\/\S*)?(?![\w-])/gi;

const as_label = (...parts: string[]): string | null => {
  const words = parts
    .map(part => (/\p{L}/u.test(part.replace(ADDRESS, " ")) ? part : part.replace(ADDRESS, " ")).replace(/\(\s*[\d\s-]*\)/g, " ").replace(/\(\s*$|^\s*\)/g, "").replace(/\s+/g, " ").replace(/^[\s:,/\u2010-\u2015-]+|[\s:,/\u2010-\u2015-]+$/g, ""))
    .filter(part => /[\p{L}\d]/u.test(part) && !/^(?:and|or|to)$/i.test(part));
  return words.length ? words.join(" ").replace(/^\(([^()]*)\)$/, "$1").trim() : null;
};

/**
 * Every number in a field with its own words, for a place that would otherwise
 * have one "Call" button. A number the field calls a hotline or crisis line comes
 * first and a text telephone last; the rest stay in the order they are written.
 */
export function phone_choices(value: string | null | undefined): PhoneChoice[] {
  const written = value ?? "";
  const links = find_phone_numbers(written);
  // Where one number's words stop and the next one's begin.
  const cuts = [0, ...Array.from(written.matchAll(/[|\u00b7\u2502;\n]|(?<=[)\d])\.(?=\s+\p{Lu})/gu), cut => cut.index), written.length];
  for (const comma of written.matchAll(/,/g)) {
    const from = Math.max(...cuts.filter(cut => cut <= comma.index));
    const to = Math.min(...cuts.filter(cut => cut > comma.index));
    const inside = links.filter(link => link.start >= from && link.end <= to);
    if (inside.some(link => link.end <= comma.index) && inside.some(link => link.start > comma.index)) cuts.push(comma.index);
  }
  cuts.sort((a, b) => a - b);

  const found = new Map<string, PhoneChoice & { is_tty: boolean }>();
  for (const [index, from] of cuts.slice(0, -1).entries()) {
    const to = cuts[index + 1];
    const inside = links.filter(link => link.start >= from && link.end <= to);
    // The words before each number, then what follows the last one.
    const between = [...inside, null].map((link, at) => written.slice(inside[at - 1]?.end ?? (from === 0 ? 0 : from + 1), link?.start ?? to));
    // "206-555-0100 main / 206-555-0111 crisis": each number's words come after it. Not when a
    // colon points words at the number behind them, and not when only brackets follow the last one.
    const words_follow = inside.length > 1 && as_label(between[0]) === null
      && as_label(between[inside.length].replace(/\([^()]*\)/g, " ")) !== null
      && !between.slice(1, -1).some(words => /:\s*$/.test(words));
    for (const [at, link] of inside.entries()) {
      let after = between[at + 1];
      const second_line = after.match(/^\s*\/\s*\d{1,4}(?!\d)/)?.[0] ?? "";
      after = after.slice(second_line.length);
      const in_brackets = after.match(/^\s*\([^()]*\)/)?.[0] ?? "";
      const before = words_follow && at > 0 ? "" : at === 0 ? between[0]
        : between[at].replace(/^\s*\/\s*\d{1,4}(?!\d)/, "").replace(/^\s*\([^()]*\)/, "");
      const label = as_label(before, words_follow || at === inside.length - 1 ? after : in_brackets) ?? (link.is_tty ? "TTY" : null);
      const same = found.get(link.href);
      if (!same) found.set(link.href, { text: link.text + second_line, href: link.href, label, is_tty: link.is_tty });
      else if (label && label !== same.label) same.label = same.label ? `${same.label}, ${label}` : label;
    }
  }
  const place = ({ label, is_tty }: { label: string | null; is_tty: boolean }) => is_tty ? 2 : label && CRISIS_WORDS.test(label) ? 0 : 1;
  return [...found.values()].sort((a, b) => place(a) - place(b)).map(({ text, href, label }) => ({ text, href, label }));
}

/** An address line as stored, or null when it is only a stray number. */
export function street_address(value: string | null | undefined): string | null {
  return value && /[a-z]/i.test(value) ? value : null;
}
