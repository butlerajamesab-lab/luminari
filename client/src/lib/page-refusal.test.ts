import { createTRPCClient } from "@trpc/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppRouter } from "../../../server/routers";
import { forget_sign_in_refusal, note_page_refusal, page_refusal } from "./page-refusal";
import { plain_refusal_words } from "./refusal-words";
import { trpc_links } from "./trpc-links";

beforeEach(() => vi.stubGlobal("window", { location: { origin: "http://localhost" } }));
afterEach(() => vi.unstubAllGlobals());

const refused_with = (status: number, body: string): Promise<any> => createTRPCClient<AppRouter>({
  links: [plain_refusal_words, ...trpc_links(async () => new Response(body, { status, headers: { "content-type": "application/json" } }))],
}).cases.list.query().then(() => { throw new Error("answered"); }, error => error);
const SIGN_IN = '{"ok":false,"error":"invite_only_sign_in_required"}';
const NOT_ADMITTED = '{"ok":false,"error":"invite_only_not_invited"}';

it("remembers why a page is empty, for that page only", async () => {
  note_page_refusal(await refused_with(401, SIGN_IN), "/docket");
  expect(page_refusal("/docket")).toBe("sign_in");
  expect(page_refusal("/welcome")).toBeNull();
  note_page_refusal(await refused_with(403, NOT_ADMITTED), "/docket");
  expect(page_refusal("/docket")).toBe("not_admitted");
});

it("leaves every other error to the page", async () => {
  note_page_refusal(await refused_with(500, SIGN_IN.replace("invite_only_sign_in_required", "something_else")), "/jobs");
  note_page_refusal(await refused_with(502, "<html>Bad gateway</html>"), "/jobs");
  expect(page_refusal("/jobs")).toBeNull();
});

it("forgets a sign-in refusal once the person signs in, but not a closed account", async () => {
  note_page_refusal(await refused_with(401, SIGN_IN), "/docket");
  forget_sign_in_refusal();
  expect(page_refusal("/docket")).toBeNull();
  note_page_refusal(await refused_with(403, NOT_ADMITTED), "/docket");
  forget_sign_in_refusal();
  expect(page_refusal("/docket")).toBe("not_admitted");
});

it("says a refusal in plain words, and leaves Lighthouse's own errors as they are", async () => {
  expect((await refused_with(401, SIGN_IN)).message).toBe("Sign in to see this.");
  expect((await refused_with(403, NOT_ADMITTED)).message).toBe("Your account can't see this yet.");
  const own = JSON.stringify([{ error: { json: { message: "Pick a state first", code: -32000, data: { code: "BAD_REQUEST", httpStatus: 400 } } } }]);
  expect((await refused_with(400, own)).message).toBe("Pick a state first");
});
