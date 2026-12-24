import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/** The account, the case and the help saved to it are made up, in an in-memory database, read through the real router. */
const connection = vi.hoisted(() => ({ database: null as any, pool: null as any }));
vi.mock("./db", () => ({
  get db() { return connection.database; },
  getPool: () => connection.pool,
}));

import * as schema from "../drizzle/schema";
import { caseStateRouter } from "./routers/case-state";
import { NAME_NOT_LISTED } from "./services/shown-entry";

const ADDRESS = "made.up@office.example.org";
const help = caseStateRouter.createCaller({
  req: { headers: {} }, res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id: 10, role: "user", name: "Made-up person", login_method: "supabase" },
} as any) as any;

let database: PGlite;
beforeAll(async () => {
  database = await PGlite.create({ extensions: { pgcrypto } });
  connection.database = drizzle(database, { schema });
  connection.pool = { query: (sql: string, values: unknown[]) => database.query(sql, values) };
  for (const table of [schema.cases, schema.caseState, schema.caseFlags] as PgTable[]) {
    const { name, columns } = getTableConfig(table);
    await database.exec(`create table ${name} (${columns.map(column => `"${column.name}" ${column.columnType === "PgEnumColumn" ? "text" : column.getSQLType()}`).join(", ")});`);
  }
  await database.exec(`create extension pgcrypto;
    create table case_resource_links (case_id int, user_id int, resource_ref text, resource_name text, source_lane text, link_hash text unique, created_at bigint, removed_at bigint);
    insert into case_resource_links (case_id, resource_ref, resource_name, link_hash, created_at) values (1, 'saved-before', '${ADDRESS}', 'a', 1);`);
  await connection.database.insert(schema.cases).values({ id: 1, userId: 10, title: "Made-up case" });
});
afterAll(() => database.close());

it("shows help saved earlier under a name a person can read", async () => {
  const { resource_links } = await help.get({ case_id: 1 });
  expect(resource_links).toMatchObject([{ resource_ref: "saved-before", resource_name: NAME_NOT_LISTED }]);
});
