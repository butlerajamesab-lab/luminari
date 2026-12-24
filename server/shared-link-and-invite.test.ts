import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Made-up accounts, links and invitations in an in-memory database, asked through the real routes. */
const connection = vi.hoisted(() => ({ database: null as any, pool: null as any, signed_in: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => connection.pool,
  get_database_host_label: () => "made-up-links",
}));
vi.mock("./db", async (importOriginal) => ({
  ...await importOriginal<typeof import("./db")>(),
  getPool: () => connection.pool,
  getSharedCaseData: async (case_id: number) => {
    if (case_id === 2) throw new Error("made-up database fault");
    return case_id === 1 ? { case: { id: 1, name: "Made-up case" } } : null;
  },
  notifyShareAccessed: async () => {},
}));
vi.mock("./_core/context", () => ({ createContext: async () => ({ user: connection.signed_in }) }));

import { INVITATION_NOT_OPENED, SHARED_LINK_NOT_OPENED } from "../shared/shared-link";
import { access_after_invite } from "./invite-access";
import { appRouter } from "./routers";
import { invite_redemption_router } from "./routes/invite-redemption-router";

const database = new PGlite();
const DAY = 86_400_000;
beforeAll(async () => {
  connection.database = drizzle(database);
  const query = (text: string, values?: unknown[]) =>
    database.query(text, values as any[]).then((result) => ({ ...result, rowCount: result.rows.length || result.affectedRows || 0 }));
  connection.pool = { query, connect: async () => ({ query, release: () => {} }) };
  await database.exec(`
    create table share_links (
      id serial primary key, case_id integer, created_by integer, token text, label text, permissions text,
      expires_at bigint, access_count integer default 0, last_accessed_at bigint, revoked_at bigint, created_at bigint
    );
    create table users (
      id integer primary key, open_id text, name text, email text, login_method text, role text, plan text,
      created_at bigint, updated_at bigint, last_signed_in bigint
    );
    create table admin_invites (
      id serial primary key, token text, created_by integer, target_role text, target_plan text, label text,
      max_uses integer, use_count integer default 0, expires_at bigint, invite_status text default 'active', created_at bigint
    );
    create table invite_redemptions (id serial primary key, invite_id integer, user_id integer, redeemed_at bigint);
  `);
}, 60_000);
afterAll(() => database.close());
beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

const caller = (user: any) => appRouter.createCaller({
  req: { headers: {} }, res: {}, auth: { auth_status: "authenticated_profile_resolved" }, user,
} as any);
const helper = { id: 20, role: "user", login_method: "supabase", name: "Made-up helper" };

describe("a shared link", () => {
  beforeAll(() => database.query(`
    insert into share_links (case_id, created_by, token, permissions, expires_at, revoked_at) values
      (1, 10, 'open', 'read_only', $1, null), (1, 10, 'expired', 'read_only', 1, null),
      (1, 10, 'withdrawn', 'read_only', $1, 5), (1, 10, 'withdrawn-and-expired', 'read_only', 1, 1),
      (2, 10, 'case-fault', 'read_only', $1, null), (3, 10, 'case-gone', 'read_only', $1, null)`, [Date.now() + DAY]));

  const answer = async (token: string) => {
    try {
      return { opened: (await caller(helper).share.access({ token })).case.name };
    } catch (error: any) {
      return { code: error.code, message: error.message, cause: error.cause };
    }
  };

  it("opens while it is good, and counts the visit", async () => {
    expect(await answer("open")).toEqual({ opened: "Made-up case" });
    const { rows } = await database.query(`select access_count from share_links where token = 'open'`);
    expect(rows).toEqual([{ access_count: 1 }]);
  });

  it("gives every other code the same answer", async () => {
    const same = { code: "NOT_FOUND", message: SHARED_LINK_NOT_OPENED, cause: undefined };
    for (const token of ["made-up", "", "expired", "withdrawn", "withdrawn-and-expired", "case-fault", "case-gone"]) {
      expect([token, await answer(token)]).toEqual([token, same]);
    }
    const { rows } = await database.query(`select token from share_links where access_count > 0`);
    expect(rows).toEqual([{ token: "open" }]);
    await database.exec("alter table share_links rename to share_links_away");
    expect(await answer("open")).toEqual(same);
    await database.exec("alter table share_links_away rename to share_links");
  });
});

describe("accepting an invitation", () => {
  it.each([
    ["admin", "enterprise", "user", "free", "admin", "enterprise", false],
    ["admin", "free", "user", "advocacy", "admin", "advocacy", true],
    ["user", "professional", "user", "advocacy", "user", "professional", false],
    ["user", "professional", "admin", "advocacy", "admin", "professional", true],
    ["user", "free", "user", "analyst", "user", "analyst", true],
    ["user", "a plan added later", "user", "enterprise", "user", "a plan added later", false],
  ])("%s on %s, offered %s on %s, ends as %s on %s", (role, plan, offered_role, offered_plan, end_role, end_plan, changed) => {
    expect(access_after_invite({ role, plan }, { role: offered_role, plan: offered_plan })).toEqual({ role: end_role, plan: end_plan, changed });
  });

  const redeem_by = {
    "the invitation page": async (user: any, token: string) => {
      connection.signed_in = user;
      const server = express().use(express.json()).use(invite_redemption_router).listen(0, "127.0.0.1");
      await new Promise((ready) => server.once("listening", ready));
      try {
        const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/redeem`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
        });
        return { status: response.status, ...await response.json() };
      } finally {
        server.close();
      }
    },
    "the other redeem tool": (user: any, token: string) => caller(user).invites.redeem({ token }),
  };

  let next_id = 100;
  it.each(Object.keys(redeem_by) as Array<keyof typeof redeem_by>)("never lowers a stored account, through %s", async (way) => {
    const accept = async (role: string, plan: string, offered_role: string, offered_plan: string) => {
      const id = next_id++;
      await database.query(`insert into users (id, role, plan) values ($1, $2, $3)`, [id, role, plan]);
      await database.query(
        `insert into admin_invites (token, target_role, target_plan, max_uses, expires_at) values ($1, $2, $3, 1, $4)`,
        [`invite-${id}`, offered_role, offered_plan, Date.now() + DAY]);
      const answer = await redeem_by[way]({ id, role, login_method: "supabase" }, `invite-${id}`);
      const { rows: [account] } = await database.query<{ role: string; plan: string }>(`select role, plan from users where id = $1`, [id]);
      const { rows: [invite] } = await database.query(`select use_count, invite_status from admin_invites where token = $1`, [`invite-${id}`]);
      expect(invite).toEqual({ use_count: 1, invite_status: "exhausted" });
      expect(answer).toMatchObject(account);
      return account;
    };
    expect(await accept("admin", "enterprise", "user", "advocacy")).toEqual({ role: "admin", plan: "enterprise" });
    expect(await accept("user", "professional", "user", "advocacy")).toEqual({ role: "user", plan: "professional" });
    expect(await accept("user", "free", "user", "advocacy")).toEqual({ role: "user", plan: "advocacy" });
  });

  it("accepts one stored with no end date or no use limit on the invitation page, once", async () => {
    await database.query(`insert into users (id, role, plan) values (80, 'user', 'free'), (81, 'user', 'free')`);
    await database.query(`
      insert into admin_invites (token, target_role, target_plan, max_uses, use_count, expires_at) values
        ('blank-end-date', 'user', 'advocacy', 1, 0, null), ('blank-limit', 'user', 'advocacy', null, null, $1)`, [Date.now() + DAY]);
    const redeem = (id: number, token: string) => redeem_by["the invitation page"]({ id, role: "user" }, token);
    for (const token of ["blank-end-date", "blank-limit"]) {
      expect([token, await redeem(80, token)]).toMatchObject([token, { status: 200, ok: true }]);
      expect([token, await redeem(81, token)]).toMatchObject([token, { status: 404, error: INVITATION_NOT_OPENED }]);
    }
  });

  it("gives every code that can't be used the same answer, and changes nothing", async () => {
    await database.query(`insert into users (id, role, plan) values (90, 'user', 'free')`);
    await database.query(`
      insert into admin_invites (token, target_role, target_plan, max_uses, use_count, expires_at, invite_status) values
        ('shut-withdrawn', 'admin', 'analyst', 1, 0, $1, 'revoked'), ('shut-used', 'admin', 'analyst', 1, 1, $1, 'exhausted'),
        ('shut-used-but-active', 'admin', 'analyst', 1, 1, $1, 'active'), ('shut-expired', 'admin', 'analyst', 1, 0, 1, 'active'),
        ('shut-marked-expired', 'admin', 'analyst', 1, 0, $1, 'expired')`, [Date.now() + DAY]);
    const person = { id: 90, role: "user", login_method: "supabase" };
    const answers = async (token: string) => [
      await caller(null).invites.validate({ token }),
      await redeem_by["the invitation page"](person, token),
      await redeem_by["the other redeem tool"](person, token).catch((error: any) => ({ code: error.code, message: error.message })),
    ];
    for (const token of ["shut-never-made", "shut-withdrawn", "shut-used", "shut-used-but-active", "shut-expired", "shut-marked-expired"]) {
      expect([token, await answers(token)]).toEqual([token, [
        { valid: false, reason: INVITATION_NOT_OPENED },
        { status: 404, ok: false, error: INVITATION_NOT_OPENED },
        { code: "NOT_FOUND", message: INVITATION_NOT_OPENED },
      ]]);
    }
    const { rows } = await database.query(`select role, plan from users where id = 90`);
    expect(rows).toEqual([{ role: "user", plan: "free" }]);
  });
});
