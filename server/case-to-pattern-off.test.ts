import { PGlite } from "@electric-sql/pglite";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/** Every table Lighthouse defines, empty, in an in-memory database, with one made-up case. */
const connection = vi.hoisted(() => ({ database: null as any, client: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => ({ on: () => undefined, query: (text: string, values?: unknown[]) => connection.client.query(text, values) }),
  get_database_host_label: () => "made-up-tables",
}));

import * as schema from "../drizzle/schema";
import {
  CASE_TO_PATTERN_IS_OFF, checkPatternTriggers, linkCaseToPatterns, normalizeAndStoreSignals,
  runCaseToPatternPipeline,
} from "./case-to-pattern-pipeline";
import { evaluatePatternCandidates, runCasePatternBridge, storeCaseSignals } from "./case-pattern-bridge";
import { appRouter } from "./routers";

const CASE = 4_071;
const NAME = "Quillfeather Rentals";
/** The case itself, the state and flags kept beside it, and its own history. */
const THE_CASES_OWN = ["audit_trail", "case_flags", "case_state", "cases"];

const as = (id: number, role: "user" | "admin" = "user") => appRouter.createCaller({
  req: { headers: {} },
  res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id, role, name: `Made-up person ${id}`, login_method: "supabase" },
} as any) as any;
const input = { caseId: CASE, claimType: "security_deposit", entities: [NAME], damages: 1_234, location: "WA" };
const off = { code: "PRECONDITION_FAILED", message: CASE_TO_PATTERN_IS_OFF };

const tables = new Map(Object.values(schema).filter((value): value is PgTable => is(value, PgTable)).map(table => [getTableConfig(table).name, getTableConfig(table)]));
const client = new PGlite();

async function tables_with_rows() {
  const found: string[] = [];
  for (const name of tables.keys()) {
    const { rows } = await client.query<{ n: number }>(`select count(*)::int as n from "${name}"`);
    if (rows[0].n > 0) found.push(name);
  }
  return found.sort();
}

beforeAll(async () => {
  connection.client = client;
  connection.database = drizzle(client, { schema });
  for (const { name, columns } of tables.values()) {
    const types = columns.map(column => `"${column.name}" ${/^(text|integer|bigint|smallint|numeric|boolean|jsonb?|real|double precision|timestamp|date|uuid|serial|bigserial|varchar|time)\b/.test(column.getSQLType()) ? column.getSQLType() : "text"}`);
    await client.exec(`create table "${name}" (${types.join(", ")});`);
  }
  await connection.database.insert(schema.cases).values({ id: CASE, userId: 10, title: `Deposit kept by ${NAME}` });
}, 60_000);
afterAll(() => client.close());

it("refuses the action for the owner and for the admin, in plain words", async () => {
  await expect(as(10).operationalWorkflow.runCaseToPattern(input)).rejects.toMatchObject(off);
  await connection.database.insert(schema.cases).values({ id: CASE + 1, userId: 1, title: "The admin's own made-up case" });
  await expect(as(1, "admin").operationalWorkflow.runCaseToPattern({ ...input, caseId: CASE + 1 })).rejects.toMatchObject(off);
});

it("refuses at every function that writes, so another caller can't start it either", async () => {
  const signals = [{ signalType: "deposit_violation", entity: NAME, jurisdiction: "WA", confidenceScore: 30, observedValue: 1_234, description: NAME }];
  await expect(runCaseToPatternPipeline(input)).rejects.toMatchObject(off);
  await expect(normalizeAndStoreSignals(CASE, signals)).rejects.toMatchObject(off);
  await expect(checkPatternTriggers("deposit_violation", "WA")).rejects.toMatchObject(off);
  await expect(linkCaseToPatterns(CASE, ["1"])).rejects.toMatchObject(off);
});

it("refuses the Workbench's two Patterns buttons, for one case and for all of them", async () => {
  await expect(as(10).casePatternBridge.runBridge({ caseId: CASE })).rejects.toMatchObject(off);
  await expect(as(10).casePatternBridge.bulkRunBridge()).rejects.toMatchObject(off);
  await expect(runCasePatternBridge(CASE, 10)).rejects.toMatchObject(off);
  await expect(storeCaseSignals(CASE, 10, [])).rejects.toMatchObject(off);
  await expect(evaluatePatternCandidates([], CASE)).rejects.toMatchObject(off);
});

it("leaves every table but the case's own as it was, a close deadline included", async () => {
  await as(10).case_state.commit_procedural_path({
    case_id: CASE,
    path_label: `Claim against ${NAME}`,
    deadlines: [{ label: `Answer ${NAME}`, date: "2027-01-02", days_remaining: 2, critical: true }],
  });
  expect(tables.size).toBeGreaterThan(400);
  const found = await tables_with_rows();
  expect(found).toContain("case_state");
  expect(found.filter(name => !THE_CASES_OWN.includes(name))).toEqual([]);
});
