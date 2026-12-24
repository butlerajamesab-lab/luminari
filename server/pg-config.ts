import { Client, Pool } from "pg";
import { install_database_pool_lease_guard } from "./database-pool-lease-guard";
import { error_kind } from "./_core/error-words";

const fast_fail_connection_string = "postgresql://x:x@127.0.0.1:1/x";
const stripped_database_url_params = [
  "sslmode",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "pgbouncer",
  "connect_timeout",
];

let missing_database_url_warning_issued = false;

type database_pool_options = {
  label?: string;
  connection_timeout_millis?: number;
  max?: number;
  idle_timeout_millis?: number;
  max_uses?: number;
  keep_alive?: boolean;
  query_timeout_millis?: number;
  client_lease_timeout_millis?: number;
  application_name?: string;
};

/**
 * The derived-work worker permits a single bounded database query to run for
 * up to 180 seconds. Give its checked-out client enough lease time to reach
 * that query's own timeout and cleanly record a retry; keep the shorter leak
 * guard on the public web process.
 */
export function resolve_database_client_lease_timeout_millis(
  configured_timeout_millis: number | undefined,
  environment: { LIGHTHOUSE_RUNTIME_ROLE?: string } = process.env,
): number {
  const configured = configured_timeout_millis ?? 60_000;
  return environment.LIGHTHOUSE_RUNTIME_ROLE === "worker"
    ? Math.max(configured, 200_000)
    : configured;
}

/** Keep the canonical transaction-pooler client alive across the observed
 * 60-second worker pulse and 120-second admission interval. This changes only
 * idle client lifetime, not pool size, lease guard, query timeout or web policy.
 */
export function resolve_canonical_pool_idle_timeout_millis(
  environment: { LIGHTHOUSE_RUNTIME_ROLE?: string } = process.env,
): number {
  return environment.LIGHTHOUSE_RUNTIME_ROLE === "worker" ? 150_000 : 10_000;
}

export function get_database_url(): string | undefined {
  return process.env.DATABASE_URL?.trim() || undefined;
}

export function sanitize_database_url_for_pg(connection_string: string): string {
  try {
    const url = new URL(connection_string);
    for (const key of stripped_database_url_params) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return connection_string;
  }
}

export function get_database_host_label(connection_string = get_database_url()): string {
  if (!connection_string) return "unconfigured";
  try {
    return new URL(connection_string).hostname;
  } catch {
    return "invalid-url";
  }
}

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];

/**
 * Whether the configured database is on this computer. The database client
 * itself says which host it would reach, because an address can name one host
 * and carry another in its options.
 */
export function database_is_local(connection_string = get_database_url()): boolean {
  if (!connection_string) return false;
  try {
    const { host } = new Client({ connectionString: sanitize_database_url_for_pg(connection_string) });
    return LOCAL_HOSTS.includes(host);
  } catch {
    return false;
  }
}

/**
 * The isolated CI PostgreSQL service does not expose TLS. Disable TLS only
 * for explicit test-mode loopback hosts; every production or remote database
 * retains the current SSL connection behavior byte-for-byte.
 */
export function resolve_database_ssl(
  connection_string: string,
  environment: { NODE_ENV?: string } = process.env,
): false | { rejectUnauthorized: false } {
  if (environment.NODE_ENV === "test") {
    try {
      const host = new URL(connection_string).hostname;
      if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
        return false;
      }
    } catch {
      // Unknown URLs never disable TLS.
    }
  }
  return { rejectUnauthorized: false };
}

export function create_database_pool(options: database_pool_options = {}): Pool {
  const label = options.label ?? "DB";
  const connection_string = get_database_url();

  if (!connection_string) {
    if (!missing_database_url_warning_issued) {
      console.warn(`[${label}] DATABASE_URL is not configured; database queries will fail fast until it is set.`);
      missing_database_url_warning_issued = true;
    }
    return new Pool({
      connectionString: fast_fail_connection_string,
      connectionTimeoutMillis: 1000,
    });
  }

  const sanitized_connection_string = sanitize_database_url_for_pg(connection_string);

  // Supabase pooling requirement: DATABASE_URL must point at the transaction
  // pooler on port 6543 (NOT the direct connection on 5432). The transaction
  // pooler does not support session-level prepared statements, so prepared
  // statements must stay disabled. node-postgres only emits a prepared
  // statement when a query is given a `name`; the canonical pool never names
  // queries, and drizzle's node-postgres driver does not prepare unless
  // `.prepare()` is called explicitly — keep it that way (postgres.js
  // equivalent: `postgres(DATABASE_URL, { prepare: false })`).
  const connection_timeout_millis = options.connection_timeout_millis ?? 10000;
  const idle_timeout_millis = options.idle_timeout_millis ?? 30000;
  const max_uses = options.max_uses ?? 7500;
  const keep_alive = options.keep_alive ?? true;
  const query_timeout_millis = options.query_timeout_millis;
  const client_lease_timeout_millis = resolve_database_client_lease_timeout_millis(
    options.client_lease_timeout_millis,
  );

  const pool = new Pool({
    connectionString: sanitized_connection_string,
    connectionTimeoutMillis: connection_timeout_millis,
    ssl: resolve_database_ssl(sanitized_connection_string),
    idleTimeoutMillis: idle_timeout_millis,
    maxUses: max_uses,
    keepAlive: keep_alive,
    ...(options.max !== undefined ? { max: options.max } : {}),
    ...(query_timeout_millis !== undefined ? { query_timeout: query_timeout_millis } : {}),
    ...(options.application_name ? { application_name: options.application_name } : {}),
  });
  pool.on("error", (err) => {
    console.error(`[${label}] Unexpected PostgreSQL pool error:`, error_kind(err));
  });
  install_database_pool_lease_guard(pool, {
    timeout_ms: client_lease_timeout_millis,
    warn_ms: Math.min(10_000, client_lease_timeout_millis),
  });
  // Do not issue session-level SET commands from the pool connect event. The
  // canonical DATABASE_URL uses Supavisor transaction mode, where session
  // settings are unsupported, and EventEmitter listeners are not awaited.
  // A fire-and-forget setup query can therefore race the caller's first query.
  // query_timeout is enforced by node-postgres on each client instead.
  console.log(`[${label}] PostgreSQL pool initialized via sanitized DATABASE_URL with SSL. Host: ${get_database_host_label(connection_string)}`);
  return pool;
}
