import { createTRPCClient } from "@trpc/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppRouter } from "../../../server/routers";
import { server_refusal } from "./server-refusal";
import { trpc_links } from "./trpc-links";

beforeEach(() => vi.stubGlobal("window", { location: { origin: "http://localhost" } }));
afterEach(() => vi.unstubAllGlobals());

const refused_with = async (answer: () => Promise<Response>) => {
  const client = createTRPCClient<AppRouter>({ links: trpc_links(answer) });
  return client.intake.converse.mutate({ situationType: "other", messages: [{ role: "user", content: "a story" }] }).then(() => "answered", server_refusal);
};
const answer = (status: number, body: string) => async () => new Response(body, { status, headers: { "content-type": "application/json" } });
const lighthouse_error = (status: number, code: string) => answer(status, JSON.stringify([{ error: { json: { message: "x", code: -32000, data: { code, httpStatus: status } } } }]));

it.each([
  ["the gate asks for a sign-in", answer(401, '{"ok":false,"error":"invite_only_sign_in_required"}'), "sign_in"],
  ["the gate doesn't admit the account", answer(403, '{"ok":false,"error":"invite_only_not_invited"}'), "not_admitted"],
  ["the gate can't check the account", answer(503, '{"ok":false,"error":"authentication_temporarily_unavailable"}'), "no_answer"],
  ["the host answers with its own error page", answer(502, "<html>Bad gateway</html>"), "no_answer"],
  ["the connection drops", async () => { throw new TypeError("Failed to fetch"); }, "no_answer"],
  ["the sign-in ran out", lighthouse_error(401, "UNAUTHORIZED"), "sign_in"],
  ["Lighthouse answers with its own error", lighthouse_error(400, "BAD_REQUEST"), null],
])("when %s", async (_name, fetch, reason) => {
  expect(await refused_with(fetch as () => Promise<Response>)).toBe(reason);
});
