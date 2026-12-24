import type { RequestHandler } from "express";

/**
 * Washington's child abuse hotline is 866-363-4276 (866-END-HARM). Some stored
 * entries give it as 800-363-4276. Until those rows are repaired, the number is
 * put right as an answer leaves the server, and the rows stay as they are.
 *
 * Source: https://dcyf.wa.gov/safety/report-abuse, read 2026-12-24.
 *
 * TEMPORARY: once no stored row holds 800-363-4276, remove this file, its test
 * and its uses in trpc.ts, document-export-service.ts, _core/index.ts and
 * core/index.ts.
 */
const GAP = String.raw`[\s.()\[\]\-\u2010-\u2015\u2212/·•]{0,3}`;
const STORED_NUMBER = new RegExp(String.raw`(?<!\d)(\+?1${GAP})?([(\[]?)800(${GAP})(363${GAP}4276|END${GAP}HARM)(?![A-Za-z0-9])`, "gi");
const MIGHT_HOLD_IT = /4276|harm/i;

export function correct_number_in_text(text: string): string {
  if (!MIGHT_HOLD_IT.test(text)) return text;
  return text.replace(STORED_NUMBER, (_all, country = "", bracket: string, gap: string, rest: string) => `${country}${bracket}866${gap}${rest}`);
}

function is_plain_object(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** The same answer with the number put right. The input is never changed: it may be held in a cache. */
export function correct_number_in<T>(value: T): T {
  if (typeof value === "string") return correct_number_in_text(value) as T;
  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    value.forEach((item, index) => {
      const next = correct_number_in(item);
      if (next !== item) (copy ??= value.slice())[index] = next;
    });
    return (copy ?? value) as T;
  }
  if (!is_plain_object(value)) return value;
  let copy: Record<string, unknown> | null = null;
  for (const [key, item] of Object.entries(value)) {
    const next = correct_number_in(item);
    if (next !== item) (copy ??= { ...value })[key] = next;
  }
  return (copy ?? value) as T;
}

/** A person's own files are shown exactly as they are, whatever they say. */
export function is_a_persons_own_file(path: string): boolean {
  return path.startsWith("documents.");
}

/** For the routes that answer with JSON outside tRPC. */
export const correct_number_in_json: RequestHandler = (_req, res, next) => {
  const send_json = res.json.bind(res);
  res.json = body => send_json(correct_number_in(body));
  next();
};
