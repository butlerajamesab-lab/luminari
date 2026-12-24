import { DrizzleQueryError } from "drizzle-orm";
import { error_kind, is_outside_error } from "./error-words";

/**
 * When a database query fails, Drizzle puts the values it was given in the error's
 * message, and those can be what a person typed. This keeps the query and the reason
 * in our logs and leaves the values out, wherever the error was caught.
 */
/** A value can hold new lines of its own, even one that looks like a line of the stack. So everything after "params:" goes. */
const VALUES = /(Failed query: [\s\S]*?\nparams: )[\s\S]*/;
const without_values = (text: string) => text.replace(VALUES, "$1(left out)");

function clean(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return without_values(value);
  if (value instanceof DrizzleQueryError) {
    const cause = value.cause as (Error & { code?: string }) | undefined;
    return [without_values(value.stack ?? value.message), cause && `Cause: ${error_kind(cause)}`]
      .filter(Boolean).join("\n");
  }
  if (value instanceof Error && is_outside_error(value) && !value.message.includes("Failed query: ") && !(value.cause instanceof DrizzleQueryError)) {
    return error_kind(value);
  }
  if (value instanceof Error) {
    return value.cause instanceof DrizzleQueryError
      ? `${without_values(value.stack ?? value.message)}\n${clean(value.cause)}`
      : value.message.includes("Failed query: ") ? without_values(value.stack ?? value.message) : value;
  }
  if (value && typeof value === "object" && depth < 3 && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clean(entry, depth + 1)]));
  }
  return value;
}

export function keep_query_values_out_of_logs(target: Pick<Console, "log" | "info" | "warn" | "error"> = console): void {
  for (const level of ["log", "info", "warn", "error"] as const) {
    const write = target[level].bind(target);
    target[level] = (...args: unknown[]) => write(...args.map(arg => clean(arg)));
  }
}
