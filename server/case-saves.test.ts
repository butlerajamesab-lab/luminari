import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/** The account, the case and what is saved to it are made up, in an in-memory database, saved through the real routers. */
const connection = vi.hoisted(() => ({ database: null as any, pool: { query: (_sql: string, _values?: unknown[]): any => undefined } }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => connection.pool,
  get_database_host_label: () => "made-up-saves",
}));

import * as schema from "../drizzle/schema";
import { appendSignalFlowLog } from "./canonical-enforcement";
import { createSnapshot } from "./engines/time-travel-engine";
import { appRouter } from "./routers";

const person = appRouter.createCaller({
  req: { headers: {} }, res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id: 10, role: "user", name: "Made-up person", login_method: "supabase" },
} as any) as any;

let database: PGlite;
const rows = async (sql: string) => (await database.query<any>(sql)).rows;

beforeAll(async () => {
  database = await PGlite.create({ extensions: { pgcrypto } });
  connection.database = drizzle(database, { schema });
  connection.pool.query = (sql, values) => database.query(sql, values as unknown[]);
  // The live findings table keeps its case and snapshot as numbers.
  for (const table of [schema.cases, schema.caseCollaborators, schema.findings, schema.provenanceAuditLogs, schema.dataSnapshots, schema.patternRegistry] as PgTable[]) {
    const { name, columns } = getTableConfig(table);
    await database.exec(`create table ${name} (${columns.map(column => `"${column.name}" ${column.columnType === "PgEnumColumn" ? "text" : column.getSQLType() === "uuid" ? "integer" : column.getSQLType()}`).join(", ")});`);
  }
  // The live table, as its migration makes it.
  await database.exec(`create extension pgcrypto;
    create table case_resource_links (id bigint generated always as identity primary key, case_id integer not null, user_id integer not null,
      resource_ref text not null, resource_name text, source_lane text, link_hash text not null unique, created_at bigint not null, removed_at bigint);
    create table signal_flow_logs (id serial primary key, signal_id_sfl text, vector_path text, flow_density numeric, visibility_metadata jsonb, processed_at bigint);`);
  await connection.database.insert(schema.cases).values({ id: 1, userId: 10, title: "Made-up case" });
  await database.exec("insert into findings (id, case_id, title) values (3, 1, 'Made-up finding')");
}, 60_000);
afterAll(() => database.close());

it("attaches help from the directory to a case, once, and brings it back after it was taken off", async () => {
  const attach = () => person.case_state.commit_resource({ case_id: 1, resource_ref: "made-up-office", resource_name: "Made-up office", source_lane: "made_up" });
  const link_hash = createHash("sha256").update("1:made-up-office").digest("hex");
  await attach();
  await attach();
  expect(await rows("select * from case_resource_links")).toMatchObject([{ case_id: 1, user_id: 10, resource_ref: "made-up-office", resource_name: "Made-up office", link_hash, removed_at: null }]);
  await person.case_state.remove_commit({ case_id: 1, item_type: "resource", resource_ref: "made-up-office" });
  expect((await rows("select removed_at from case_resource_links"))[0].removed_at).not.toBeNull();
  await attach();
  expect(await rows("select removed_at from case_resource_links")).toEqual([{ removed_at: null }]);
});

it("flags a finding for review once, and says it worked", async () => {
  expect(await person.provenance.flagForReview({ findingId: 3, reason: "Made-up reason" })).toEqual({ success: true });
  expect(await rows("select id, action_type, target_id from provenance_audit_logs")).toEqual([{ id: 1, action_type: "flag_for_review", target_id: 3 }]);
});

it("gives back the number of a saved snapshot and a saved signal path", async () => {
  expect((await createSnapshot("pattern_registry" as any)).snapshotId).toBe(1);
  const entry = { signalId: "made-up", vectorPath: "a>b", flowDensity: 1, visibilityMetadata: { sourceTable: "made_up", sourceId: "1", timestamp: 1 } };
  expect(await appendSignalFlowLog(entry)).toEqual({ id: 1 });
});
