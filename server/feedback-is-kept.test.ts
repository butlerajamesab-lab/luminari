import { inspect } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Made-up accounts and messages in an in-memory database, through the real routes. */
const connection = vi.hoisted(() => ({ query: null as any, send_outside: vi.fn() }));
vi.mock("./_core/notification", () => ({ notifyOwner: connection.send_outside }));
vi.mock("./pg-config", async original => ({
  ...await original<typeof import("./pg-config")>(),
  create_database_pool: () => ({ on: () => undefined, query: (text: string, values?: unknown[]) => connection.query(text, values) }),
  get_database_host_label: () => "made-up-feedback",
}));

import { readFileSync } from "node:fs";
import { find_registered_client_route, REGISTERED_CLIENT_ROUTE_PATTERNS } from "../shared/client-route-registry";
import { FEEDBACK_NOT_SAVED } from "../shared/feedback";
import { appRouter } from "./routers";

const database = new PGlite();
const outside = vi.fn();
const person = { id: 7, role: "user", login_method: "supabase", name: "Made-up person" };
const admin = { id: 1, role: "admin", login_method: "supabase", name: "Made-up admin" };
const feedback = (user: unknown) => appRouter.createCaller({
  req: { headers: {} }, res: {}, auth: { auth_status: "authenticated_profile_resolved" }, user,
} as any).feedback;

beforeAll(async () => {
  connection.query = (text: string, values?: unknown[]) => database.query(text, values as any[]);
  // The columns of the live table, its spare one included.
  await database.exec(`
    create table user_feedback (
      id serial primary key, user_id integer not null, case_id integer,
      user_feedback_feedback_type_enum varchar not null default 'suggestion', message text not null, current_page varchar,
      feedback_type varchar not null default 'suggestion', pipeline_type varchar, status varchar not null default 'new', created_at bigint not null
    );
    create table users (id integer primary key, name text, email text);
    insert into users values (7, 'Made-up person', 'person@example.test');
  `);
}, 60_000);
afterAll(async () => { vi.unstubAllGlobals(); await database.close(); });
beforeEach(async () => {
  await database.exec("truncate user_feedback restart identity");
  outside.mockReset().mockRejectedValue(new Error("nothing may be sent"));
  vi.stubGlobal("fetch", outside);
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
});

describe("a message from the helper button", () => {
  it("is saved, and sent nowhere", async () => {
    const saved = await feedback(person).submit({ feedbackType: "question", message: "  How do I add a photo?  ", currentPage: "/cases" });
    expect(saved).toEqual({ id: 1, success: true });
    const { rows } = await database.query("select id, user_id, feedback_type, message, current_page, status from user_feedback");
    expect(rows).toEqual([{ id: 1, user_id: 7, feedback_type: "question", message: "How do I add a photo?", current_page: "/cases", status: "new" }]);
    expect(outside).not.toHaveBeenCalled();
    expect(connection.send_outside).not.toHaveBeenCalled();
  });

  it("is never called received when it wasn't saved, and its words reach neither the answer nor the log", async () => {
    await database.exec("alter table user_feedback add constraint refuse_all check (id < 0)");
    try {
      const refusal = await feedback(person).submit({ feedbackType: "other", message: "private words" }).catch((error: unknown) => error as Error);
      expect(refusal).toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: FEEDBACK_NOT_SAVED });
      expect(inspect([refusal, (refusal as Error).cause, vi.mocked(console.error).mock.calls], { depth: 8 })).not.toContain("private words");
      expect(vi.mocked(console.error).mock.calls).toEqual([["[Feedback] a message was not saved. Database code:", "23514"]]);
    } finally {
      await database.exec("alter table user_feedback drop constraint refuse_all");
    }
  });

  it("keeps the kind of page it was sent from, and nothing else from the address", async () => {
    const sent: [string, string | null][] = [
      ["/cases", "/cases"],
      ["/documents/made-up-part", "/documents/:id"],
      ["/documents/made-up-part/?q=made-up-part#made-up-part", "/documents/:id"],
      ["/made-up-part", null],
      ["/documents/made-up-part/more", null],
      ["https://example.test/documents/made-up-part", null],
      [`/documents/${"made-up-part".repeat(50)}`, "/documents/:id"],
      ["", null],
      ...REGISTERED_CLIENT_ROUTE_PATTERNS.map(page => [page.replace(/:\w+/g, "made-up-part"), page] as [string, string]),
    ];
    for (const [currentPage] of sent) await feedback(person).submit({ feedbackType: "other", message: "hello", currentPage });
    const { rows } = await database.query<{ current_page: string | null }>("select current_page from user_feedback order by id");
    expect(rows.map(row => row.current_page)).toEqual(sent.map(([, kept]) => kept));
    expect(JSON.stringify(rows)).not.toContain("made-up-part");
    // The browser doesn't send the rest either.
    expect(readFileSync("client/src/components/LuminariHelper.tsx", "utf8")).toContain("currentPage: find_registered_client_route(window.location.pathname)");
  });

  it("answers quickly however long the address is", async () => {
    const started = performance.now();
    await feedback(person).submit({ feedbackType: "other", message: "hello", currentPage: `${"/".repeat(200_000)}x` });
    expect(find_registered_client_route(`${"/".repeat(200_000)}x`)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1_000);
    expect((await database.query("select current_page from user_feedback")).rows).toEqual([{ current_page: null }]);
  });

  it("is read by an admin only, newest first, with who sent it", async () => {
    await feedback(person).submit({ feedbackType: "praise", message: "first" });
    await feedback({ ...person, id: 99 }).submit({ feedbackType: "bug_report", message: "second", currentPage: "/foia" });
    expect(await feedback(admin).list({})).toMatchObject([
      { message: "second", feedbackType: "bug_report", currentPage: "/foia", userId: 99, sender_name: null, sender_email: null },
      { message: "first", feedbackType: "praise", status: "new", userId: 7, sender_name: "Made-up person", sender_email: "person@example.test" },
    ]);
    for (const user of [person, null]) {
      await expect(feedback(user).list({})).rejects.toThrow();
      await expect(feedback(user).updateStatus({ feedbackId: 1, status: "resolved" })).rejects.toThrow();
    }
    expect((await database.query("select distinct status from user_feedback")).rows).toEqual([{ status: "new" }]);
  });

  it("can be marked by an admin, and one that isn't there can't", async () => {
    await feedback(person).submit({ feedbackType: "suggestion", message: "a bigger button" });
    expect(await feedback(admin).updateStatus({ feedbackId: 1, status: "reviewed" })).toEqual({ success: true });
    expect(await feedback(admin).list({})).toMatchObject([{ status: "reviewed" }]);
    await expect(feedback(admin).updateStatus({ feedbackId: 50, status: "reviewed" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
