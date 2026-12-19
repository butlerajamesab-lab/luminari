import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Never fall back to DATABASE_URL: this suite creates and drops only its own
// random schema, in an explicitly selected local test database. PR Test's
// existing PostgreSQL service supplies SCHEMA_GUARD_DB_URL in GitHub Actions.
const selected_url = process.env.QUARTERLY_EXPORT_TEST_DATABASE_URL?.trim()
  || (process.env.GITHUB_ACTIONS === "true" ? process.env.SCHEMA_GUARD_DB_URL?.trim() : undefined);
function local_test_url(value: string | undefined) {
  if (!value) return undefined;
  const parsed = new URL(value);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
    || parsed.searchParams.has("host") || parsed.searchParams.has("hostaddr")) {
    throw new Error("Quarterly export claim tests require an explicit loopback PostgreSQL URL");
  }
  // Connection-string options override pg Pool's options field. Remove them
  // so the isolated search_path and bounded SQL timeouts below always win.
  parsed.searchParams.delete("options");
  return parsed.toString();
}
const test_url = local_test_url(selected_url);
const connection = vi.hoisted(() => ({ pool: null as Pool | null }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => {
    if (!connection.pool) throw new Error("Isolated test pool has not been initialized");
    return connection.pool;
  },
  get_database_host_label: () => "isolated-quarterly-export-test",
}));

// The production claim, transaction implementation and pg driver stay intact.
import { claim_scheduled_export_run } from "./quarterly-export-cron";
import { MANUAL_EXPORT_CREATED_BY, SCHEDULED_EXPORT_CREATED_BY } from "./quarterly-export-schedule";

// Real export_spine_runs timestamps from the Lighthouse database: run 80, a
// hand-started full export that completed on 2026-11-25.
const RUN_80_CREATED_AT = 1795588667836;
const DAY_MS = 24 * 60 * 60 * 1000;

type Pause = { reached: () => void; resume: Promise<void> };
let lock_pause: Pause | undefined;

// Pause one claimer right after PostgreSQL grants it the claim lock, so the
// other claimers start while it is held. pg_locks below proves they wait on
// that lock, rather than inferring it from elapsed time.
function instrument(client: PoolClient) {
  const original_query = client.query.bind(client);
  client.query = ((...args: any[]) => {
    const text = typeof args[0] === "string" ? args[0] : args[0]?.text;
    const pause = lock_pause;
    if (pause && /pg_advisory_xact_lock/.test(text ?? "")) {
      lock_pause = undefined;
      return (async () => {
        const result = await (original_query as any)(...args);
        pause.reached();
        await bounded(pause.resume, "release the first claimer");
        return result;
      })();
    }
    return (original_query as any)(...args);
  }) as typeof client.query;
}

async function bounded<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), 5_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function pause_after_lock() {
  let reached!: () => void;
  let release!: () => void;
  const paused = new Promise<void>(resolve => { reached = resolve; });
  const resume = new Promise<void>(resolve => { release = resolve; });
  lock_pause = { reached, resume };
  return { paused, release };
}

describe.skipIf(!test_url)("quarterly scheduled export claim on PostgreSQL", () => {
  const schema = `quarterly_export_test_${randomUUID().replaceAll("-", "")}`;
  let observer: Pool;
  let pool: Pool;

  beforeAll(async () => {
    observer = new Pool({
      connectionString: test_url,
      max: 1,
      connectionTimeoutMillis: 3_000,
      options: "-c statement_timeout=7000 -c lock_timeout=6000",
    });
    await observer.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({
      connectionString: test_url,
      max: 6,
      connectionTimeoutMillis: 3_000,
      options: `-c search_path=${schema} -c statement_timeout=7000 -c lock_timeout=6000`,
    });
    pool.on("connect", instrument);
    connection.pool = pool;
    // Columns as they are in the Lighthouse database. The decoy mirrors the
    // live public.pg_advisory_xact_lock(integer, bigint) overload: the claim
    // must reach pg_catalog's lock, never a same-named function on the path.
    await pool.query(`
      CREATE TABLE export_spine_runs (
        id serial PRIMARY KEY, export_type_esr text, bundle_name_esr text,
        status_esr text, created_at_esr bigint, completed_at_esr bigint,
        created_by_esr text, file_path_esr text, file_url_esr text,
        bundle_size_esr text, bundle_manifest_json_esr text, error_message_esr text
      );
      CREATE FUNCTION pg_advisory_xact_lock(p_namespace integer, p_key bigint) RETURNS void
        LANGUAGE plpgsql AS $fn$ BEGIN RAISE EXCEPTION 'decoy lock overload was called'; END $fn$;
    `);
  }, 15_000);

  afterAll(async () => {
    await pool?.end();
    if (observer) {
      try { await observer.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
      finally { await observer.end(); }
    }
  }, 15_000);

  beforeEach(async () => {
    lock_pause = undefined;
    await pool.query("TRUNCATE export_spine_runs RESTART IDENTITY");
  });

  async function runs() {
    return (await pool.query(
      "SELECT id, status_esr, created_by_esr FROM export_spine_runs ORDER BY id",
    )).rows;
  }

  it("lets exactly one of five simultaneous claims through; the rest wait on the lock and skip", async () => {
    const gate = pause_after_lock();
    const first = claim_scheduled_export_run(RUN_80_CREATED_AT + DAY_MS);
    await bounded(gate.paused, "first claimer holds the lock");

    const others = Array.from({ length: 4 }, () => claim_scheduled_export_run(RUN_80_CREATED_AT + DAY_MS));
    const deadline = Date.now() + 4_000;
    let waiting = 0;
    while (Date.now() < deadline) {
      waiting = Number((await observer.query(
        "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
      )).rows[0].count);
      if (waiting === 4) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(waiting).toBe(4);

    gate.release();
    const results = await bounded(Promise.all([first, ...others]), "all claims finish");

    const claimed = results.filter(result => result.outcome === "claimed");
    const skipped = results.filter(result => result.outcome === "skipped");
    expect(claimed).toHaveLength(1);
    expect(skipped).toHaveLength(4);
    const claimed_run_id = claimed[0].outcome === "claimed" ? claimed[0].run.run_id : null;
    for (const result of skipped) {
      expect(result).toEqual({ outcome: "skipped", reason: "already_running", last_run_id: claimed_run_id });
    }
    expect(await runs()).toEqual([
      { id: claimed_run_id, status_esr: "running", created_by_esr: SCHEDULED_EXPORT_CREATED_BY },
    ]);
  });

  it("does not count hand-started runs as the schedule", async () => {
    await pool.query(
      `INSERT INTO export_spine_runs (export_type_esr, status_esr, created_at_esr, created_by_esr)
       VALUES ('full', 'completed', $1, 'quarterly-auto-export'), ('full', 'completed', $1, $2)`,
      [RUN_80_CREATED_AT, MANUAL_EXPORT_CREATED_BY],
    );
    const result = await claim_scheduled_export_run(RUN_80_CREATED_AT + DAY_MS);
    expect(result.outcome).toBe("claimed");
    expect((await runs()).map(row => row.created_by_esr)).toEqual([
      "quarterly-auto-export",
      MANUAL_EXPORT_CREATED_BY,
      SCHEDULED_EXPORT_CREATED_BY,
    ]);
  });

  it("skips without writing when a scheduled run completed within 30 days", async () => {
    await pool.query(
      `INSERT INTO export_spine_runs (export_type_esr, status_esr, created_at_esr, created_by_esr)
       VALUES ('full', 'completed', $1, $2)`,
      [RUN_80_CREATED_AT, SCHEDULED_EXPORT_CREATED_BY],
    );
    const result = await claim_scheduled_export_run(RUN_80_CREATED_AT + 10 * DAY_MS);
    expect(result).toEqual({ outcome: "skipped", reason: "completed_recently", last_run_id: 1 });
    expect(await runs()).toHaveLength(1);
  });

  it("claims past a running row left over from a crash more than 2 hours ago", async () => {
    await pool.query(
      `INSERT INTO export_spine_runs (export_type_esr, status_esr, created_at_esr, created_by_esr)
       VALUES ('full', 'running', $1, $2)`,
      [RUN_80_CREATED_AT, SCHEDULED_EXPORT_CREATED_BY],
    );
    const result = await claim_scheduled_export_run(RUN_80_CREATED_AT + 3 * 60 * 60 * 1000);
    expect(result.outcome).toBe("claimed");
    expect(await runs()).toHaveLength(2);
  });
});
