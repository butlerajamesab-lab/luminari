import { expect, it } from "vitest";
import { api_refusal_for, forget_sign_in_refusal, note_api_refusal } from "./api-refusal";

const refusal = (error: string, status: number) => new Response(JSON.stringify({ ok: false, error }), { status });

it("remembers the front gate's refusal for that page only and leaves the body readable", async () => {
  const response = refusal("invite_only_sign_in_required", 401);
  await note_api_refusal(response, "/docket");
  expect(api_refusal_for("/docket")).toBe("sign_in_required");
  expect(api_refusal_for("/welcome")).toBeNull();
  expect(await response.json()).toMatchObject({ ok: false });
  await note_api_refusal(refusal("invite_only_not_invited", 403), "/docket");
  expect(api_refusal_for("/docket")).toBe("not_admitted");
});

it("ignores other failures", async () => {
  await note_api_refusal(refusal("invite_only_sign_in_required", 500), "/jobs");
  await note_api_refusal(new Response("not json", { status: 401 }), "/jobs");
  await note_api_refusal(refusal("some_other_error", 403), "/jobs");
  expect(api_refusal_for("/jobs")).toBeNull();
});

it("forgets a sign-in refusal once the person signs in, but not a closed account", async () => {
  await note_api_refusal(refusal("invite_only_sign_in_required", 401), "/docket");
  forget_sign_in_refusal();
  expect(api_refusal_for("/docket")).toBeNull();
  await note_api_refusal(refusal("invite_only_not_invited", 403), "/docket");
  forget_sign_in_refusal();
  expect(api_refusal_for("/docket")).toBe("not_admitted");
});
