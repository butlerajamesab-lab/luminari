import { getPool } from "./db";

/**
 * Login plan step 6: the access level stored on the account (decided by
 * Alexander 2026-12-07). guided = the person seeking help, advocate = whoever
 * helps them, professional = lawyers, government staff, legislators. Admin is
 * not a level: it stays public.users.role.
 *
 * Off unless LIGHTHOUSE_ACCESS_LEVELS is exactly "true", because the table
 * (supabase/proposals/20261220_user_access_level.proposal.sql) is applied only
 * with Alexander's yes. Off = nothing is read or written.
 */
export const ACCESS_LEVELS = ["guided", "advocate", "professional"] as const;
export type access_level = (typeof ACCESS_LEVELS)[number];
export const DEFAULT_ACCESS_LEVEL: access_level = "guided";

export function access_levels_enabled(environment: NodeJS.ProcessEnv = process.env): boolean {
  return environment.LIGHTHOUSE_ACCESS_LEVELS === "true";
}

export function is_access_level(value: unknown): value is access_level {
  return typeof value === "string" && (ACCESS_LEVELS as readonly string[]).includes(value);
}

type query_runner = { query: <T>(sql: string, params: unknown[]) => Promise<{ rows: T[] }> };
const pool_runner = (): query_runner => getPool() as unknown as query_runner;

/** The account's level, guided when none was chosen; null when the switch is off. */
export async function read_access_level(
  user_id: number,
  runner: query_runner = pool_runner(),
  environment: NodeJS.ProcessEnv = process.env,
): Promise<access_level | null> {
  if (!access_levels_enabled(environment)) return null;
  const result = await runner.query<{ access_level: string }>(
    "select access_level from public.user_access_level where user_id = $1",
    [user_id],
  );
  const stored = result.rows[0]?.access_level;
  return is_access_level(stored) ? stored : DEFAULT_ACCESS_LEVEL;
}

/** The person's own choice; never touches role or plan. */
export async function write_access_level(
  user_id: number,
  level: access_level,
  runner: query_runner = pool_runner(),
  environment: NodeJS.ProcessEnv = process.env,
): Promise<access_level> {
  if (!access_levels_enabled(environment)) throw new Error("access_levels_not_enabled");
  if (!is_access_level(level)) throw new Error("access_level_invalid");
  await runner.query(
    `insert into public.user_access_level (user_id, access_level)
       values ($1, $2)
     on conflict (user_id) do update set access_level = excluded.access_level, updated_at = now()`,
    [user_id, level],
  );
  return level;
}
