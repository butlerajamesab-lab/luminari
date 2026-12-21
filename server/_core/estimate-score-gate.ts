import type { RuntimeUser } from "./user-resolver";

/**
 * Estimate-score gate (Alexander, 2026-12-21): scores that estimate how
 * strong, likely, relevant or severe something is "are helpful in some
 * cases" but are not for the public. They stay available behind a real
 * admin sign-in and are withheld from every other response.
 *
 * Why a real sign-in and not adminProcedure: when
 * SINGLE_OPERATOR_PUBLIC_READ=1, anonymous queries under the listed
 * prefixes run as a synthesized admin user (login_method
 * "single_operator_public_read"), so adminProcedure does not hold back
 * readers. This gate looks at the caller's own session before any
 * fallback user is attached.
 *
 * While LIGHTHOUSE_INVITE_ONLY is on, the invite-only gate in front of
 * /api already refuses anyone who is not signed in with an admitted role
 * (checked on the live site 2026-12-21: anonymous tRPC calls get 401).
 * This gate is what keeps the rule true once that door opens, or once a
 * non-admin role is admitted.
 *
 * Measured values (counts, completeness, freshness, coverage, event
 * velocity) are not estimates and are not listed here.
 */

/** Field names that always carry an estimate score, on any procedure. */
export const ESTIMATE_SCORE_FIELD_NAMES: ReadonlySet<string> = new Set([
  "relevance_score",
  "relevanceScore",
  "severity_score",
  "influence_score",
  "responsiveness_score",
  "weightedScore",
  "rawScore",
  "effectivenessScore",
  "impactScore",
  "escalationProbability",
  "avgSuccessScore",
  "successScore",
  "priorityScore",
  "matchScore",
  "avgMatchScore",
  "riskScore",
  // The same estimates under their snake_case names: several resolvers
  // return database column names as they are.
  "weighted_score",
  "raw_score",
  "effectiveness_score",
  "impact_score",
  "escalation_probability",
  "avg_success_score",
  "success_score",
  "priority_score",
  "match_score",
  "avg_match_score",
  "risk_score",
]);

/**
 * Generic field names ("score", "avgScore") are estimates only on these
 * procedures. Elsewhere the same names hold measured values, so they are
 * matched by procedure path and never globally.
 */
export const ESTIMATE_SCORE_FIELDS_BY_PATH: Readonly<Record<string, readonly string[]>> = {
  "supportMatcher.match": ["score"],
  "supportMatcher.matchForCase": ["score"],
  "operationalWorkflow.aggregateMemory": ["avgScore", "avg_score"],
};

/**
 * Every procedure under these routers averages the strategy memory's
 * success estimate (AVG(avg_success_score)), under generic names.
 */
export const ESTIMATE_SCORE_FIELDS_BY_PREFIX: Readonly<Record<string, readonly string[]>> = {
  "memoryOverlay.": ["avgScore", "avg_score", "overall_avg_score"],
};

/** Procedures whose whole answer is an estimate score. */
export const ESTIMATE_SCORE_ONLY_PATHS: ReadonlySet<string> = new Set([
  "enforcementIntel.scoreContradiction",
  "enforcementIntel.scoreAllContradictions",
]);

export const SINGLE_OPERATOR_PUBLIC_READ_LOGIN_METHOD = "single_operator_public_read";

export function can_view_estimate_scores(ctx: {
  user?: RuntimeUser | null;
  isSystem?: boolean;
}): boolean {
  if (ctx.isSystem) return true;
  const user = ctx.user;
  if (!user) return false;
  if (user.login_method === SINGLE_OPERATOR_PUBLIC_READ_LOGIN_METHOD) return false;
  return user.role === "admin";
}

function is_plain_object(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function withhold_in(value: unknown, names: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    for (let index = 0; index < value.length; index += 1) {
      const next = withhold_in(value[index], names);
      if (next !== value[index]) {
        if (!copy) copy = value.slice();
        copy[index] = next;
      }
    }
    return copy ?? value;
  }
  if (!is_plain_object(value)) return value;
  let copy: Record<string, unknown> | null = null;
  for (const key of Object.keys(value)) {
    const current = value[key];
    const next = names.has(key)
      ? (current === null || current === undefined ? current : null)
      : withhold_in(current, names);
    if (next !== current) {
      if (!copy) copy = { ...value };
      copy[key] = next;
    }
  }
  return copy ?? value;
}

/**
 * Returns the answer with every estimate score set to null. The input is
 * never changed: services may hold the same object in a cache that an
 * admin session reads next. Parts with nothing to withhold are returned
 * as the same reference.
 */
export function withhold_estimate_scores(path: string, data: unknown): unknown {
  const extra: string[] = [...(ESTIMATE_SCORE_FIELDS_BY_PATH[path] ?? [])];
  for (const [prefix, fields] of Object.entries(ESTIMATE_SCORE_FIELDS_BY_PREFIX)) {
    if (path.startsWith(prefix)) extra.push(...fields);
  }
  const names = extra.length > 0
    ? new Set<string>([...ESTIMATE_SCORE_FIELD_NAMES, ...extra])
    : ESTIMATE_SCORE_FIELD_NAMES;
  return withhold_in(data, names);
}
