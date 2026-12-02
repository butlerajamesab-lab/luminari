/**
 * Explicit preparation lock for the shared LegiScan transport. This is an
 * operational deny switch, not a new quota or a source-admission rule.
 * Unset preserves the existing deployed policy; an invalid value denies.
 * Configure on every process that can use the shared transport before a
 * preparation campaign. The database reservation remains mandatory in normal mode.
 */
export const LEGISCAN_PREPARATION_LOCK_ERROR = "legiscan_paid_requests_blocked_for_preparation";

export function paid_legiscan_requests_allowed(
  environment: Record<string, string | undefined> = process.env,
): boolean {
  const preparation = environment.GENOME_CORPUS_PREPARATION_ONLY;
  const paid = environment.LEGISCAN_PAID_REQUESTS_ENABLED;
  // An explicitly enabled preparation mode wins even if another switch
  // mistakenly enables paid access. Invalid nonempty configuration is denied.
  if (preparation !== undefined && preparation !== "false") return false;
  if (paid !== undefined && paid !== "true") return false;
  return true;
}

export function assert_paid_legiscan_requests_allowed(
  environment: Record<string, string | undefined> = process.env,
): void {
  if (!paid_legiscan_requests_allowed(environment)) {
    throw new Error(LEGISCAN_PREPARATION_LOCK_ERROR);
  }
}
