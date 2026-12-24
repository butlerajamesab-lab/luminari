import { PGlite } from "@electric-sql/pglite";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

/** The accounts, the case and its file are made up, in an in-memory database, read through the real router. */
const connection = vi.hoisted(() => ({ database: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => ({}),
  get_database_host_label: () => "made-up-files",
}));

import * as schema from "../drizzle/schema";
import { appRouter } from "./routers";

const PRINTERS = ["log", "info", "warn", "error", "debug"] as const;
const as = (id: number) => appRouter.createCaller({
  req: { headers: {} },
  res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id, role: "user", name: `Made-up person ${id}`, login_method: "supabase" },
} as any) as any;

let database: PGlite;
let printed: ReturnType<typeof vi.fn>;

beforeAll(async () => {
  database = new PGlite();
  connection.database = drizzle(database, { schema });
  for (const table of [schema.cases, schema.documents, schema.caseCollaborators] as PgTable[]) {
    const { name, columns } = getTableConfig(table);
    await database.exec(`create table ${name} (${columns.map(column => `"${column.name}" ${column.getSQLType()}`).join(", ")});`);
  }
  await connection.database.insert(schema.cases).values({ id: 1, userId: 10, title: "Made-up case" });
  await connection.database.insert(schema.documents).values({
    id: 5, caseId: 1, filename: "made-up-letter.pdf", s3Key: "made-up/address", s3Url: "supabase://made-up/address", textContent: "made-up words",
  });
  // The first read also prints how the connection is set up.
  await as(10).cases.list();
});
afterAll(() => database.close());
beforeEach(() => {
  printed = vi.fn();
  for (const printer of PRINTERS) vi.spyOn(console, printer).mockImplementation(printed);
});

it("gives the owner the case's files, and prints nothing", async () => {
  const files = await as(10).documents.list({ caseId: 1 });
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ id: 5, filename: "made-up-letter.pdf", textContent: "made-up words" });
  expect(printed).not.toHaveBeenCalled();
});

it("gives the case list, and prints nothing", async () => {
  expect(await as(10).cases.list()).toMatchObject([{ id: 1 }]);
  expect(printed).not.toHaveBeenCalled();
});

it("refuses anyone else, and prints nothing about the files", async () => {
  await expect(as(20).documents.list({ caseId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(printed.mock.calls.flat().map(String).join(" ")).not.toMatch(/made-up/);
});
