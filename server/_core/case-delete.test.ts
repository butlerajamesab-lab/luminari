import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Who may delete a case or what is in it, asked of the real router.
 *
 * The accounts and cases are made up and live in an in-memory database. The
 * delete steps themselves are replaced, so each test sees only whether the
 * caller got as far as deleting.
 */
const connection = vi.hoisted(() => ({ database: null as any }));
const removed = vi.hoisted(() => vi.fn());
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("../pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("../pg-config")>(),
  create_database_pool: () => ({}),
  get_database_host_label: () => "made-up-cases",
}));
vi.mock("../hard-delete-canonical", () => ({
  hardDeleteCase: async (id: number) => { removed("case", id); return { auditHash: "", cascadedEntities: [] }; },
  hardDeleteDocument: async (id: number) => { removed("document", id); return {}; },
}));
vi.mock("../db", async (importOriginal) => ({
  ...await importOriginal<typeof import("../db")>(),
  getDocument: async (id: number) => ({ id, caseId: id }),
  verifyDocumentOwnership: async (id: number) => ({ id, caseId: id }),
  getEvidenceItem: async (id: number) => ({ id, caseId: `00000000-0000-4000-8000-00000000000${id}` }),
  deleteEvidenceItem: async (id: number) => { removed("evidence", id); },
}));

import { appRouter } from "../routers";

const person = (id: number, role: "user" | "admin" = "user", login_method = "supabase") => ({ id, role, login_method, name: `Made-up person ${id}` });
const people = {
  owner: person(10),
  reader: person(20),
  writer: person(21),
  stranger: person(30),
  admin: person(1, "admin"),
};
type Person = keyof typeof people;

const SHARED_CASE = 1;
const ADMINS_CASE = 2;
const SHARED_WITH_ADMIN = 3;

let database: PGlite;
beforeAll(async () => {
  database = new PGlite();
  connection.database = drizzle(database);
  await database.exec(`
    create table cases (
      id integer primary key, user_id integer, name text, description text, status text,
      created_at bigint, updated_at bigint, domain text, container text, pipeline_type text, manual_lens_overrides text
    );
    insert into cases (id, user_id, name) values (1, 10, 'Made-up case A'), (2, 1, 'Made-up case B'), (3, 10, 'Made-up case C');
    create table case_collaborators (
      id serial primary key, case_id integer not null, user_id integer not null,
      case_collaborators_access_level_enum varchar(64) not null default 'READ_ONLY',
      granted_by integer not null, granted_at bigint
    );
    insert into case_collaborators (case_id, user_id, case_collaborators_access_level_enum, granted_by)
      values (1, 20, 'READ_ONLY', 10), (1, 21, 'WRITE', 10), (3, 1, 'WRITE', 10);
    create table case_identity_bridge (case_uuid uuid primary key, legacy_case_id integer not null unique);
    insert into case_identity_bridge select ('00000000-0000-4000-8000-00000000000' || n)::uuid, n from generate_series(1, 3) n;
  `);
}, 60_000);
afterAll(() => database.close());
beforeEach(() => {
  removed.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const DELETES = {
  case: (caller: any, id: number) => caller.cases.delete({ id }),
  document: (caller: any, id: number) => caller.documents.hardDelete({ documentId: id, reason: "Made-up reason" }),
  evidence: (caller: any, id: number) => caller.evidenceLayer.delete({ id }),
};
async function ask(kind: keyof typeof DELETES, who: Person, case_id: number) {
  const caller = appRouter.createCaller({
    req: { headers: {} }, res: {}, auth: { auth_status: "authenticated_profile_resolved" }, user: people[who],
  } as any);
  try {
    await DELETES[kind](caller, case_id);
    return "deleted";
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

describe.each(["case", "document", "evidence"] as const)("deleting a %s for good", (kind) => {
  it.each([["owner", SHARED_CASE], ["admin", ADMINS_CASE], ["admin", SHARED_WITH_ADMIN]] as const)(
    "works for the %s of case %i",
    async (who, case_id) => {
      expect(await ask(kind, who, case_id)).toBe("deleted");
      expect(removed.mock.calls).toEqual([[kind, case_id]]);
    },
  );

  it.each(["reader", "writer", "stranger"] as const)("is refused to a %s, and nothing is removed", async (who) => {
    expect(await ask(kind, who, SHARED_CASE)).toBe("FORBIDDEN");
    expect(removed).not.toHaveBeenCalled();
  });
});

it("every tool that deletes a case, a document or evidence asks the same question first", () => {
  const procedures = Object.entries(appRouter._def.procedures as unknown as Record<string, { _def: { resolver?: unknown } }>);
  const deletes = procedures.filter(([, { _def }]) =>
    /hard_?delete_?(case|document)|deleteEvidenceItem|deleteCase\b/i.test(String(_def.resolver)));
  expect(deletes.map(([path]) => path).sort()).toEqual(["cases.delete", "documents.hardDelete", "evidenceLayer.delete"]);
  for (const [, { _def }] of deletes) expect(String(_def.resolver)).toContain("require_case_delete");
});
