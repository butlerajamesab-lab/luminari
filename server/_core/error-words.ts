/**
 * What a caught error may say, in the log and in an answer.
 *
 * An error's own sentence can repeat a value it was given. So the log gets the
 * kind of error, its code and the place in our code, and an answer gets either
 * a sentence we wrote ourselves or the plain one passed in.
 */

type error_like = { name?: unknown; code?: unknown; message?: unknown; stack?: unknown; cause?: unknown; severity?: unknown; query?: unknown; params?: unknown };

const as_error = (value: unknown): error_like | null =>
  value !== null && typeof value === "object" ? value as error_like : null;

function chain(error: unknown): error_like[] {
  const found: error_like[] = [];
  for (let next = as_error(error); next && found.length < 5 && !found.includes(next); next = as_error(next.cause)) found.push(next);
  return found;
}

const plain_code = (value: unknown): string | null =>
  typeof value === "number" || (typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value)) ? String(value) : null;

/** A name we gave the error ourselves, such as "circuit_open". Several small words joined by underscores, nothing else. */
const own_code = (value: unknown): string | null =>
  typeof value === "string" && value.length <= 80 && /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(value) ? value : null;

/** The first place in our own code, from the stack's own lines, never from the sentence above them. */
function place(error: error_like): string | null {
  if (typeof error.stack !== "string") return null;
  const sentence = typeof error.message === "string" ? error.message : "";
  const start = sentence ? error.stack.indexOf(sentence) : -1;
  const lines = (start >= 0 ? error.stack.slice(start + sentence.length) : error.stack).split("\n").slice(1);
  for (const line of lines) {
    if (line.includes("node_modules") || line.includes("node:")) continue;
    const found = line.match(/^\s+at .*?([\w.-]+\.[cm]?[jt]sx?:\d+:\d+)\)?$/);
    if (found) return found[1];
  }
  return null;
}

/** For the log: the kind of error, its code and where it happened. Never its sentence. */
export function error_kind(error: unknown): string {
  const errors = chain(error);
  if (errors.length === 0) return `not an error object (${error === null ? "null" : typeof error})`;
  const kinds = errors.map((entry) => {
    const own_name = (entry as object).constructor?.name;
    const name = [entry.name, own_name].find(value => typeof value === "string" && /^[A-Za-z_]\w{0,60}$/.test(value)) ?? "Error";
    const code = plain_code(entry.code) ?? own_code(entry.message);
    return code ? `${name} ${code}` : name;
  });
  const at = errors.map(place).find(Boolean);
  return `${kinds.join(", caused by ")}${at ? ` at ${at}` : ""}`;
}

/** True when the database, the network or the language itself wrote the sentence, not us. */
export function is_outside_error(error: unknown): boolean {
  return chain(error).some(entry =>
    entry instanceof SyntaxError || entry instanceof TypeError || entry instanceof ReferenceError || entry instanceof RangeError
    || (typeof entry.query === "string" && "params" in entry)
    || (typeof entry.code === "string" && (/^[0-9A-Z]{5}$/.test(entry.code) && "severity" in entry || /^E[A-Z]{3,}$/.test(entry.code)))
    || (typeof entry.message === "string" && entry.message.includes("Failed query: ")));
}

/** For an answer: our own sentence when we wrote one, otherwise the plain sentence passed in. */
export function sentence_for_person(error: unknown, plain: string): string {
  const message = as_error(error)?.message;
  return typeof message === "string" && message.trim() && !is_outside_error(error) ? message : plain;
}

/** What a person reads when something failed and we have no better sentence for it. */
export const SOMETHING_WENT_WRONG = "Something went wrong on our side, so this didn't finish. Please try again.";
