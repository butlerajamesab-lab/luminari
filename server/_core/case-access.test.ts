import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Whose case is it, asked of the real router and the real owner check.
 *
 * The accounts and cases are made up and live in an in-memory database. Each
 * procedure keeps every access step it has. Only its form validation and its
 * last step (the work itself) are replaced, so "reached" means the caller got
 * past every check.
 */
const connection = vi.hoisted(() => ({ database: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("../pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("../pg-config")>(),
  create_database_pool: () => ({}),
  get_database_host_label: () => "made-up-cases",
}));

import { appRouter } from "../routers";
import { CASE_ACCESS_STEPS, only_open_cases, only_open_evidence, type CaseRecordKind } from "./case-access";
import { adminProcedure } from "./trpc";
import { isAdminOnlyTrpcProcedure } from "./trpc-service-admin-middleware";

type Step = ((opts: any) => Promise<unknown>) & { _type?: string };
type Procedure = {
  (opts: unknown): Promise<unknown>;
  _def: { type: string; inputs: unknown[]; middlewares: Step[]; resolver?: unknown };
};
const procedures = Object.entries(appRouter._def.procedures as unknown as Record<string, Procedure>);
const admin_check = (adminProcedure as unknown as Procedure)._def.middlewares.at(-1)!;
const open_to_members = procedures.filter(([path, { _def }]) =>
  !_def.middlewares.includes(admin_check) && !isAdminOnlyTrpcProcedure(path));
const checked = procedures.flatMap(([path, procedure]) => {
  const step = procedure._def.middlewares.find((candidate) => CASE_ACCESS_STEPS.has(candidate));
  return step ? [{ path, procedure, rule: CASE_ACCESS_STEPS.get(step)! }] : [];
});

/** Every field name in an input form, however the form is wrapped. */
function field_names(form: unknown, seen = new Set<unknown>()): string[] {
  if (!form || typeof form !== "object" || seen.has(form)) return [];
  seen.add(form);
  const { shape, _def } = form as { shape?: object; _def?: Record<string, unknown> };
  const inner = Object.values(_def ?? {}).flatMap((part) =>
    (Array.isArray(part) ? part : [part]).flatMap((entry) => field_names(entry, seen)));
  return [
    ...Object.entries(shape ?? {}).flatMap(([name, part]) => [name, ...field_names(part, seen)]),
    ...inner,
  ];
}

const REACHED = "reached";
const CASE = 1;
const OTHER_CASE = 2;
const OWNERS_SECOND_CASE = 3;
const MISSING = 999;
const uuid = (id: number) => `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`;

const person = (id: number, role: "user" | "admin" = "user", login_method = "supabase") => ({
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id, role, name: `Made-up person ${id}`, login_method },
});
const people = {
  owner: person(10),
  reader: person(20),
  writer: person(21),
  stranger: person(30),
  admin: person(1, "admin"),
  public_read: person(1, "admin", "single_operator_public_read"),
  signed_out: { auth: { auth_status: "unauthenticated" }, user: null },
};
type Person = keyof typeof people;

/** Kinds that belong to a person and carry no case, so no one shares them. */
const PERSONAL = new Set<CaseRecordKind>(["matched_case", "intake_story"]);

let database: PGlite;
beforeAll(async () => {
  database = new PGlite();
  connection.database = drizzle(database);
  // Record N sits in case N, whatever kind it is.
  const in_case = (table: string, column: string, extra = "") => `
    create table ${table} (id integer primary key, ${column} integer ${extra});
    insert into ${table} (id, ${column}) values (1, 1), (2, 2), (3, 3);`;
  await database.exec(`
    create table cases (
      id integer primary key, user_id integer, name text, description text, status text,
      created_at bigint, updated_at bigint, domain text, container text, pipeline_type text, manual_lens_overrides text
    );
    insert into cases (id, user_id, name) values (1, 10, 'Made-up case A'), (2, 30, 'Made-up case B'), (3, 10, 'Made-up case C');
    create table case_collaborators (
      id serial primary key, case_id integer not null, user_id integer not null,
      case_collaborators_access_level_enum varchar(64) not null default 'READ_ONLY',
      granted_by integer not null, granted_at bigint
    );
    insert into case_collaborators (case_id, user_id, case_collaborators_access_level_enum, granted_by)
      values (1, 20, 'READ_ONLY', 10), (1, 21, 'WRITE', 10);
    create table case_identity_bridge (case_uuid uuid primary key, legacy_case_id integer not null unique);
    insert into case_identity_bridge values ('${uuid(1)}', 1), ('${uuid(2)}', 2), ('${uuid(3)}', 3);
    ${["assembly_filing_packets", "assembly_generated_sections", "assembly_exhibit_index",
      "strategy_matter_profile", "strategy_missing_evidence_tasks"]
      .map((table) => in_case(table, '"caseId"')).join("")}
    ${["shareable_case_links", "missing_records", "checklist_items", "documents", "presentations", "evidence_graph_edges"]
      .map((table) => in_case(table, "case_id")).join("")}
    ${in_case("generated_documents", '"caseId"')}
    ${in_case("remedy_paths", "case_id", ", user_id integer")}
    ${in_case("remedy_steps", '"pathId"')}
    ${in_case("remedy_doc_requirements", '"stepId"')}
    ${in_case("presentation_slides", "presentation_id")}
    ${in_case("evidence_proof_links", "evidence_id")}
    ${in_case("evidence_event_links", "evidence_id")}
    create table signal_extractions (id serial primary key, doc_id_se integer, case_id_se integer);
    insert into signal_extractions (doc_id_se, case_id_se) values (1, 1), (2, 2), (3, 3);
    create table strategy_paths (id text primary key, case_id uuid);
    create table evidence_items (id text primary key, case_id uuid);
    insert into strategy_paths values ('1', '${uuid(1)}'), ('2', '${uuid(2)}'), ('3', '${uuid(3)}');
    insert into evidence_items values ('1', '${uuid(1)}'), ('2', '${uuid(2)}'), ('3', '${uuid(3)}');
    create table remedy_doc_generated (doc_id text primary key, case_id integer, generated_by integer);
    insert into remedy_doc_generated values ('1', 1, 10), ('2', 2, 30), ('3', 3, 10), ('4', null, 10);
    create table intervention_submissions (submission_id text primary key, case_id integer);
    insert into intervention_submissions values ('1', 1), ('2', 2), ('3', 3);
    create table luminari_cases (id integer primary key, user_id integer);
    create table problem_intake_sessions (id integer primary key, user_id integer);
    insert into luminari_cases values (1, 10), (2, 30), (3, 10);
    insert into problem_intake_sessions values (1, 10), (2, 30), (3, 10);
  `);

  for (const { procedure } of checked) {
    procedure._def.middlewares = procedure._def.middlewares.slice(0, -1).map((step) =>
      step._type === "input"
        ? async ({ next, getRawInput }: any) => next({ input: await getRawInput() })
        : step);
    procedure._def.middlewares.push(async ({ ctx }) => ({ ok: true, data: REACHED, marker: "middlewareMarker", ctx }));
  }
}, 60_000);
afterAll(() => database.close());
beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });

const by_path = new Map(checked.map((entry) => [entry.path, entry]));
async function ask(path: string, who: Person, input: unknown): Promise<string> {
  const { procedure } = by_path.get(path)!;
  try {
    return String(await procedure({
      ctx: { req: { headers: {} }, res: {}, ...people[who] },
      path,
      type: procedure._def.type,
      getRawInput: async () => input,
      signal: undefined,
      batchIndex: 0,
    }));
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

type Checked = (typeof checked)[number];
const fields_of = ({ procedure }: Checked) => new Set(procedure._def.inputs.flatMap((form) => field_names(form)));
/** The case number and every record the procedure can name, all from one case. */
function input_for(entry: Checked, case_id: number | string, record_id: number | string = case_id) {
  const fields = fields_of(entry);
  const named = Object.keys(entry.rule.records).map((field) => [field, record_id]);
  const numbered = ["caseId", "case_id"].filter((field) => fields.has(field) && !(field in entry.rule.records));
  return Object.fromEntries([...numbered.map((field) => [field, case_id]), ...named]);
}
const is_personal = ({ rule }: Checked) => Object.values(rule.records).some((kind) => PERSONAL.has(kind));

async function expect_everywhere(
  who: Person,
  input: (entry: Checked) => unknown,
  expected: (entry: Checked) => string,
  entries = checked,
) {
  const answers = await Promise.all(entries.map(async (entry) => [entry.path, await ask(entry.path, who, input(entry))]));
  expect(Object.fromEntries(answers)).toEqual(Object.fromEntries(entries.map((entry) => [entry.path, expected(entry)])));
}

describe("a case is open to its owner and the people it was shared with", () => {
  it("lets the owner through", () => expect_everywhere("owner", (entry) => input_for(entry, CASE), () => REACHED));

  it("lets a person with read access read, and nothing more", () => expect_everywhere(
    "reader",
    (entry) => input_for(entry, CASE),
    (entry) => (entry.rule.access === "read" && !is_personal(entry) ? REACHED : "FORBIDDEN"),
  ));

  it("lets a person with write access read and change, but not share it onward", () => expect_everywhere(
    "writer",
    (entry) => input_for(entry, CASE),
    (entry) => (entry.rule.access !== "owner" && !is_personal(entry) ? REACHED : "FORBIDDEN"),
  ));

  it("refuses everyone else", () => expect_everywhere("stranger", (entry) => input_for(entry, CASE), () => "FORBIDDEN"));

  it("refuses a signed-out visitor", () =>
    expect_everywhere("signed_out", (entry) => input_for(entry, CASE), () => "UNAUTHORIZED"));

  it("refuses the public read-only account, which is not a person who signed in", () =>
    expect_everywhere("public_read", (entry) => input_for(entry, CASE), () => "FORBIDDEN"));

  it("keeps an administrator's access as it was", () =>
    expect_everywhere("admin", (entry) => input_for(entry, CASE), () => REACHED));

  it("gives a case that does not exist the same answer as someone else's", () =>
    expect_everywhere("owner", (entry) => input_for(entry, MISSING), () => "FORBIDDEN"));

  it("refuses a record from someone else's case named beside the caller's own case", () => {
    const mixed = checked.filter((entry) => Object.keys(input_for(entry, CASE)).length > 1);
    expect(mixed.length).toBeGreaterThan(0);
    return expect_everywhere("owner", (entry) => ({ ...input_for(entry, CASE, OTHER_CASE) }), () => "FORBIDDEN", mixed);
  });

  it("refuses a record from a different case, even when both are the caller's", () => {
    const mixed = checked.filter((entry) =>
      Object.keys(entry.rule.records).length > 0 && Object.keys(input_for(entry, CASE)).length > Object.keys(entry.rule.records).length);
    expect(mixed.length).toBeGreaterThan(0);
    return expect_everywhere("owner", (entry) => input_for(entry, CASE, OWNERS_SECOND_CASE), () => "FORBIDDEN", mixed);
  });

  it.each(["owner", "public_read"] as const)("refuses the %s an answer about everyone's cases", (who) => expect_everywhere(
    who,
    () => ({}),
    (entry) => (entry.rule.without_case === "allow" ? REACHED : "FORBIDDEN"),
  ));
});

describe("lists drawn from many cases", () => {
  const user = (who: "owner" | "reader" | "stranger" | "admin" | "public_read") => people[who].user as any;
  const rows = [{ case_id: 1 }, { case_id: uuid(2) }, { case_id: "3" }, { case_id: null }, { case_id: MISSING }];

  it("keep the cases a person may open, by number or by the newer id", async () => {
    const keep = (who: Parameters<typeof user>[0]) => only_open_cases(user(who), rows, (row) => row.case_id);
    expect(await keep("owner")).toEqual([rows[0], rows[2]]);
    expect(await keep("reader")).toEqual([rows[0]]);
    expect(await keep("stranger")).toEqual([rows[1]]);
    expect(await keep("public_read")).toEqual([]);
    expect(await keep("admin")).toEqual(rows);
  });

  it("keep evidence links whose evidence is in such a case", async () => {
    const links = [{ evidenceId: 1 }, { evidenceId: 2 }, { evidenceId: MISSING }];
    expect(await only_open_evidence(user("reader"), links)).toEqual([links[0]]);
    expect(await only_open_evidence(user("stranger"), links)).toEqual([links[1]]);
    expect(await only_open_evidence(user("admin"), links)).toEqual(links);
  });
});

describe("a procedure that takes a case has to check it", () => {
  /** The owner checks written before `case_access`, called inside the procedure. */
  const OWN_CHECK = /\b(verifyCaseOwnership|verifyCaseWriteAccess|verify_case_ownership|commit_legal_reference|require_case_delete)\b|\.getCase\(input\.caseId, ctx\.user\.id\)/;

  /** Not checked in the procedure itself, with the reason it is safe. */
  const WHY_NOT_HERE: Record<string, string> = {
    "enforcementIntel.connect_signal_artifact_to_case": "connect_signal_artifact_to_case checks write access first.",
    "enforcementIntel.list_case_signal_artifacts": "list_case_signal_artifacts checks access first.",
    "intake.createCase": "Makes a new case for the caller. The case number in its form only notes where the story began and is never opened.",
    "luminari.getActionContext": "read_case_context_subject checks access first.",
    "luminari.getContext": "read_case_context_subject checks access first.",
    "luminari.get_action_context": "read_case_context_subject checks access first.",
    "luminari.get_context": "read_case_context_subject checks access first.",
    "benefitApps.create": "Files an application under the caller's own account.",
    "benefitApps.list": "Lists only the caller's own applications.",
    "feedback.submit": "Stores the caller's own message and reads no case.",
    "uploadSessions.list": "Lists only the caller's own uploads.",
  };

  it("and every one open to members does", () => {
    const takes_a_case = open_to_members.filter(([, { _def }]) =>
      _def.inputs.flatMap((form) => field_names(form)).some((name) => /^case_?(id|uuid)s?$/i.test(name)));
    expect(takes_a_case.length).toBeGreaterThan(200);
    const unchecked = takes_a_case
      .filter(([path, { _def }]) => !by_path.has(path) && !OWN_CHECK.test(String(_def.resolver)))
      .map(([path]) => path);
    expect(unchecked.sort()).toEqual(Object.keys(WHY_NOT_HERE).sort());
  });
});
