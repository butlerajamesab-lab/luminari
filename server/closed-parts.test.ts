import { PGlite } from "@electric-sql/pglite";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** Every table Lighthouse defines, empty, in an in-memory database, with one made-up case and one made-up report. */
const connection = vi.hoisted(() => ({ database: null as any, client: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => ({ on: () => undefined, query: (text: string, values?: unknown[]) => connection.client.query(text, values) }),
  get_database_host_label: () => "made-up-tables",
}));
vi.mock("./engine-entrypoint-wrapper", async (importOriginal) => ({
  ...await importOriginal<typeof import("./engine-entrypoint-wrapper")>(),
  withEngineTracking: (_run: unknown, work: () => unknown) => work(),
}));

import * as schema from "../drizzle/schema";
import { ENV } from "./_core/env";
import { exportWithLogging } from "./reform-package-enhanced-service";
import { appRouter } from "./routers";

const CASE = 4_081;
const owner = appRouter.createCaller({
  req: { headers: {} },
  res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id: 10, role: "user", name: "Made-up person", login_method: "supabase" },
} as any) as any;
const client = new PGlite();
const count = async (table: string) => (await client.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n;

beforeAll(async () => {
  connection.client = client;
  connection.database = drizzle(client, { schema });
  const tables = Object.values(schema).filter((value): value is PgTable => is(value, PgTable)).map(getTableConfig);
  for (const { name, columns } of new Map(tables.map(table => [table.name, table])).values()) {
    const types = columns.map(column => `"${column.name}" ${/^(text|integer|bigint|smallint|numeric|boolean|jsonb?|real|double precision|timestamp|date|uuid|serial|bigserial|varchar|time)\b/.test(column.getSQLType()) ? column.getSQLType() : "text"}`);
    await client.exec(`create table "${name}" (${types.join(", ")});`);
  }
  await client.exec(`
    drop table if exists shareable_case_links, case_share_permissions, reform_packages, reform_package_exports, reform_strategy_memory;
    create table shareable_case_links (id serial, case_id int, generated_by int, access_level text, token text, expires_at bigint, view_count int, created_at bigint, last_viewed_at bigint);
    create table case_share_permissions (case_id int, allow_evidence boolean, allow_names boolean, allow_financials boolean, allow_documents boolean, allow_pattern_links boolean, created_at bigint);
    create table reform_packages (package_id text, pattern_id text, title text, status text, executive_summary text);
    create table reform_strategy_memory (id serial, pattern_id text, reform_package_id text, action_type text, action_data text, created_at bigint, created_by text);
    insert into reform_packages values ('made-up-report', 'made-up-pattern', 'A made-up report', 'draft', '{}');
  `);
  await connection.database.insert(schema.cases).values({ id: CASE, userId: 10, title: "A made-up case" });
}, 60_000);
afterAll(() => client.close());
afterEach(() => { ENV.collaborationEnabled = false; vi.restoreAllMocks(); });

describe("the Workbench's Share tab", () => {
  it("makes no link while sharing is off, even with its table in place", async () => {
    ENV.collaborationEnabled = false;
    await expect(owner.engines.caseLink.generate({ caseId: CASE })).rejects.toMatchObject({ code: "FORBIDDEN", message: "Sharing a case isn't open yet, so no link was made." });
    expect(await count("shareable_case_links")).toBe(0);
  });

  it("opens nothing with an old link while sharing is off, in the words of a link that never was", async () => {
    ENV.collaborationEnabled = true;
    const { token } = await owner.engines.caseLink.generate({ caseId: CASE });
    ENV.collaborationEnabled = false;
    expect(token).toHaveLength(64);
    const never_made = await owner.engines.caseLink.access({ token: "made-up" });
    expect(never_made).toEqual({ error: "Invalid or expired link" });
    expect(await owner.engines.caseLink.access({ token })).toEqual(never_made);
  });
});

describe("a reform report's download", () => {
  it("still arrives when its history can't be written, and says so", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const report = await exportWithLogging("made-up-report", "json", "1");
    expect(report.content).toContain("A made-up report");
    expect(report.history_saved).toBe(false);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0].join(" ")).not.toContain("made-up-report");
    expect(await count("reform_strategy_memory")).toBe(1);
  });

  it("says its history was kept when it was", async () => {
    await client.exec("create table reform_package_exports (id serial, package_id text, export_format text, export_url text, file_size int, created_at bigint, created_by text);");
    expect((await exportWithLogging("made-up-report", "markdown", "1")).history_saved).toBe(true);
    expect(await count("reform_package_exports")).toBe(1);
  });
});
