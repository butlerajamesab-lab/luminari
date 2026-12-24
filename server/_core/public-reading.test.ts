import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

type Procedure = { _def: { type: string; middlewares: unknown[]; inputs: unknown[] } };
type Person = { id: number; role: string; login_method: string } | null;

/** The named fields of a zod input, inside optional() and default() too. */
function field_names(input: any): string[] {
  if (!input?._def) return [];
  if (input.shape) return Object.keys(input.shape);
  return field_names(input._def.innerType ?? input._def.schema ?? input._def.in);
}

/**
 * Asks every procedure in the full router, and returns those the caller gets
 * past the sign-in check on. The last step of each, its own work, is swapped
 * out first, so nothing is read or changed.
 */
async function opened_to(person: Person, public_reading: "1" | "0") {
  vi.stubEnv("SINGLE_OPERATOR_PUBLIC_READ", public_reading);
  vi.resetModules();
  const { appRouter } = await import("../routers");
  const { PUBLIC_REFERENCE_LOOKUPS } = await import("./trpc");
  const procedures = appRouter._def.procedures as unknown as Record<string, Procedure>;
  const context = {
    user: person, auth: { auth_status: person ? "authenticated" : "unauthenticated" }, req: { headers: {} }, res: {},
  };
  const opened: string[] = [];
  const reader_seen: unknown[] = [];
  for (const [path, procedure] of Object.entries(procedures)) {
    const steps = procedure._def.middlewares;
    steps[steps.length - 1] = async ({ ctx }: { ctx: { user: unknown } }) => {
      reader_seen.push(ctx.user);
      return { ok: true, data: null, marker: "middlewareMarker" };
    };
    const call = procedure as unknown as (opts: object) => Promise<unknown>;
    const refused = await call({ ctx: context, getRawInput: async () => undefined, input: undefined, path, type: procedure._def.type, signal: undefined })
      .then(() => false, error => error.code === "UNAUTHORIZED");
    if (!refused) opened.push(path);
  }
  const takes_a_case = Object.keys(procedures).filter(path => procedures[path]._def.inputs.some(input =>
    field_names(input).some(name => /^(case|session|document|doc|dossier|share|conversation)_?ids?$/i.test(name))));
  return { opened, takes_a_case, reader_seen, listed: [...PUBLIC_REFERENCE_LOOKUPS], total: Object.keys(procedures).length };
}

it("opens only the listed reference lookups to a caller who hasn't signed in", async () => {
  const off = await opened_to(null, "0");
  const on = await opened_to(null, "1");
  expect(on.total).toBeGreaterThan(1000);
  const added = on.opened.filter(path => !off.opened.includes(path));
  expect(added.sort()).toEqual([...on.listed].sort());
  expect(off.opened.filter(path => !on.opened.includes(path))).toEqual([]);
  const readers = on.reader_seen.filter(user => user !== null) as Array<{ id: number; role: string }>;
  expect(readers.length).toBeGreaterThan(0);
  expect(readers.every(user => user.id === 0 && user.role === "user")).toBe(true);
}, 60_000);

it("refuses a signed-out visitor on everything that takes a case, a document, a session or a share", async () => {
  const { opened, takes_a_case } = await opened_to(null, "1");
  expect(takes_a_case.length).toBeGreaterThan(200);
  expect(takes_a_case.filter(path => opened.includes(path))).toEqual([]);
}, 60_000);

it("changes nothing for a person who signed in", async () => {
  const person = { id: 5, role: "user", login_method: "supabase" };
  expect((await opened_to(person, "1")).opened).toEqual((await opened_to(person, "0")).opened);
}, 60_000);
