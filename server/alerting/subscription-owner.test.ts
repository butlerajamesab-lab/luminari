import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The real routers and their real SQL, against a private in-memory database
// built from the migration that made these tables. Nothing live is reached.
const connection = vi.hoisted(() => ({ database: null as any }));
vi.mock("../db", () => ({
  get db() { return connection.database; },
  pool: {},
}));
vi.mock("../engine-entrypoint-wrapper", async (importOriginal) => ({
  ...await importOriginal<typeof import("../engine-entrypoint-wrapper")>(),
  withEngineTracking: (_options: unknown, run: () => unknown) => run(),
}));

import { enginesV4Router } from "../routers/engines-v4-router";
import { governedAlertingRouter } from "../routers/governed-alerting";
import { GOVERNED_CANDIDATE_SUBSCRIPTION_TYPE } from "./governed-candidate-alerts";

const OWNER = 11;
const STRANGER = 12;
const ADMIN = 1;
const PUBLIC_ALERT = 101;
const REVIEW_ALERT = 102;
const EVENT = 201;

const signed_in = (id: number) => ({
  req: { headers: {} },
  res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id, role: id === ADMIN ? "admin" : "user", login_method: "supabase" },
}) as any;
const engines = (id: number) => enginesV4Router.createCaller(signed_in(id));
const governed = (id: number) => governedAlertingRouter.createCaller(signed_in(id));

let database: PGlite;
const rows = async (sql: string) => (await database.query<Record<string, unknown>>(sql)).rows;
const subscriptions = () => rows("select * from alert_subscriptions order by id");
const events = () => rows("select * from alert_events order by id");

beforeAll(async () => {
  database = new PGlite();
  connection.database = drizzle(database);
  await database.exec(readFileSync(
    new URL("../../supabase/migrations/20261120203000_gateb_k1_alerting_substrate.sql", import.meta.url),
    "utf8",
  ));
}, 30_000);

afterAll(async () => { await database?.close(); });

beforeEach(async () => {
  await database.exec(`
    truncate alert_subscriptions, alert_events;
    insert into alert_subscriptions (id, user_id_as, subscription_type_as, is_paused_as, created_at_as, updated_at_as)
    values (${PUBLIC_ALERT}, '${OWNER}', 'pattern', 0, 1, 1),
           (${REVIEW_ALERT}, '${OWNER}', '${GOVERNED_CANDIDATE_SUBSCRIPTION_TYPE}', 0, 1, 1);
    insert into alert_events (id, subscription_id_ae, alert_type_ae, created_at_ae)
    values (${EVENT}, ${PUBLIC_ALERT}, 'pattern', 1);
  `);
});

const changes: Array<[string, (id: number) => Promise<unknown>]> = [
  ["pause an alert", (id) => engines(id).toggleSubscription({ subscriptionId: PUBLIC_ALERT, isActive: false })],
  ["delete an alert", (id) => engines(id).deleteSubscription({ subscriptionId: PUBLIC_ALERT })],
  ["delete a review alert", (id) => governed(id).deleteSubscription({ subscriptionId: REVIEW_ALERT })],
  ["mark a notification read", (id) => engines(id).markNotificationRead({ eventId: EVENT })],
];

describe("an alert subscription belongs to the account that made it", () => {
  for (const [name, change] of changes) {
    it(`refuses another account that tries to ${name}, and leaves it untouched`, async () => {
      const before = [await subscriptions(), await events()];
      await expect(change(STRANGER)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect([await subscriptions(), await events()]).toEqual(before);
    });

    it(`lets the owner ${name}`, async () => {
      const before = [await subscriptions(), await events()];
      await change(OWNER);
      expect([await subscriptions(), await events()]).not.toEqual(before);
    });

    it(`lets an administrator ${name}`, async () => {
      const before = [await subscriptions(), await events()];
      await change(ADMIN);
      expect([await subscriptions(), await events()]).not.toEqual(before);
    });
  }

  it("changes only the one asked for", async () => {
    await engines(OWNER).deleteSubscription({ subscriptionId: PUBLIC_ALERT });
    expect((await subscriptions()).map((row) => row.id)).toEqual([REVIEW_ALERT]);
  });

  it("gives the same answer for a missing alert as for someone else's", async () => {
    const missing = await engines(STRANGER).deleteSubscription({ subscriptionId: 999 }).catch((error) => error);
    const not_theirs = await engines(STRANGER).deleteSubscription({ subscriptionId: PUBLIC_ALERT }).catch((error) => error);
    expect([missing.code, missing.message]).toEqual([not_theirs.code, not_theirs.message]);
  });
});
