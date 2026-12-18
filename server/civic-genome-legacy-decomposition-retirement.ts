/**
 * Retired Lighthouse-owned automatic Rosetta decomposition conveyor.
 *
 * This is NOT Rosetta engine selection and NOT Docket ingestion. The existing
 * Genome queue still contains old, disqualified engine receipts; it must never
 * run fallback classification, backlog selection, replays, source-provider
 * pulls, trait assembly or automatic version repair. A future engine-neutral
 * explicit admission path must be a separately verified implementation.
 *
 * Do not tie this retirement to the temporary Genome publication quarantine.
 * Lifting publication quarantine must NEVER reactivate this old conveyor.
 */
export const LEGACY_GENOME_DECOMPOSITION_CONVEYOR_RETIRED = true as const;
export const LEGACY_GENOME_DECOMPOSITION_CONVEYOR_REASON =
  "civic_genome_legacy_decomposition_conveyor_retired_no_replay_or_fallback";

export function is_legacy_genome_decomposition_conveyor_retired(): boolean {
  return LEGACY_GENOME_DECOMPOSITION_CONVEYOR_RETIRED;
}

export function assert_legacy_genome_decomposition_conveyor_available(): void {
  throw new Error(LEGACY_GENOME_DECOMPOSITION_CONVEYOR_REASON);
}

/**
 * Version fetch-only lane (Alexander, 2026-12-18: "turn the workers back on").
 *
 * The Oct 17 fence above also stopped the worker that fetches each official
 * print and stores its text. This lane reopens ONLY that fetch: official
 * print -> Rosetta source document + text, then the job parks as it already
 * does ("awaiting current result"). It stays opt-in: nothing changes until
 * LEGISLATIVE_VERSION_FETCH_ONLY_ENABLED is exactly "true" on the worker.
 *
 * Still fenced, even with this lane open: the paid LegiScan fallback copy,
 * the hidden-rejection classifier, the oldest-unbound backlog selector, and
 * any decomposition or assembly (process_legislative_version still stops at
 * the retired assembly adapter). Undo: unset the flag.
 */
export const LEGISLATIVE_VERSION_FETCH_ONLY_FLAG = "LEGISLATIVE_VERSION_FETCH_ONLY_ENABLED";
export const LEGISLATIVE_VERSION_FETCH_ONLY_REASON =
  "civic_genome_version_fetch_only_lane_closed";
/** Thrown after the source is stored; the queue parks it as awaiting_current_result. */
export const LEGISLATIVE_VERSION_FETCH_ONLY_INGESTED_CODE =
  "rosetta_v12_fetch_only_source_ingested";

export function is_version_fetch_only_lane_open(
  environment: Record<string, string | undefined> = process.env,
): boolean {
  return environment[LEGISLATIVE_VERSION_FETCH_ONLY_FLAG] === "true";
}

/** Fetch-only steps may run when the lane is open; otherwise the fence holds. */
export function assert_version_fetch_lane_available(): void {
  if (!is_version_fetch_only_lane_open()) {
    assert_legacy_genome_decomposition_conveyor_available();
  }
}

/** True when the version worker must not start or cycle. */
export function is_version_fetch_lane_closed(): boolean {
  return is_legacy_genome_decomposition_conveyor_retired()
    && !is_version_fetch_only_lane_open();
}
