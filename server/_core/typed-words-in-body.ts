import type { Request, RequestHandler } from "express";
import superjson from "superjson";
import { extractTrpcProcedurePaths } from "./trpc-service-admin-middleware";

/**
 * What a person types goes in the request body, never in the address.
 *
 * The app sends every lookup as a POST. This refuses a tRPC lookup whose address
 * carries text, so a page that does it the other way fails where it is built instead
 * of quietly working. Numbers, yes/no values and lookups with no input still work by GET.
 */
export const REFUSED_MESSAGE = "This page has been updated. Reload it and try again.";

function holds_text(value: unknown): boolean {
  if (typeof value === "string") return value !== "";
  if (Array.isArray(value)) return value.some(holds_text);
  if (value && typeof value === "object") return Object.values(value).some(holds_text);
  return false;
}

/** superjson keeps the values under `json` and type notes under `meta`; only the values count. */
function values_of(envelope: unknown): unknown {
  return envelope && typeof envelope === "object" && "json" in envelope ? envelope.json : envelope;
}

export function address_carries_text(req: Pick<Request, "method" | "query">): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const raw = req.query.input;
  if (raw === undefined || raw === "") return false;
  if (typeof raw !== "string") return true;
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return true;
  }
  if (req.query.batch === undefined) return holds_text(values_of(input));
  return input !== null && typeof input === "object"
    ? Object.values(input).some(entry => holds_text(values_of(entry)))
    : holds_text(input);
}

export const refuse_typed_words_in_address: RequestHandler = (req, res, next) => {
  if (!address_carries_text(req)) return next();
  const refusal = (path: string) => ({
    error: superjson.serialize({
      message: REFUSED_MESSAGE,
      code: -32005,
      data: { code: "METHOD_NOT_SUPPORTED", httpStatus: 405, path },
    }),
  });
  const refused = extractTrpcProcedurePaths(req).map(refusal);
  res.setHeader("Allow", "POST");
  res.setHeader("Cache-Control", "no-store");
  return res.status(405).json(req.query.batch === undefined ? refused[0] ?? refusal("") : refused);
};
