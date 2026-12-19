/**
 * Quarterly Full Spine Export, exactly one run per invocation.
 * Invoked by its own Render cron job:
 *   schedule      0 0 1 *\/3 *   (00:00 UTC on Jan 1, Apr 1, Jul 1, Oct 1)
 *   start command corepack pnpm exec tsx scripts/quarterly-spine-export.ts
 *
 * Needs DATABASE_URL (transaction pooler, port 6543), LIGHTHOUSE_SUPABASE_URL
 * and LIGHTHOUSE_SUPABASE_SERVICE_ROLE_KEY, the same values the web service
 * uses (set them on the cron job in the Render dashboard).
 *
 * Exit codes: 0 = export completed or skipped by the 30-day guard,
 * 1 = export failed (the run row is marked failed and Render reports the
 * failed job), 2 = missing configuration or unexpected arguments.
 */

function missing_configuration(): string[] {
  const missing: string[] = [];
  if (!process.env.DATABASE_URL) missing.push("DATABASE_URL");
  if (!(process.env.LIGHTHOUSE_SUPABASE_URL || process.env.SUPABASE_URL)) {
    missing.push("LIGHTHOUSE_SUPABASE_URL");
  }
  if (!(process.env.LIGHTHOUSE_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    missing.push("LIGHTHOUSE_SUPABASE_SERVICE_ROLE_KEY");
  }
  return missing;
}

async function main(): Promise<number> {
  if (process.argv.length !== 2) {
    console.error("[quarterly-spine-export] takes no arguments");
    return 2;
  }
  const missing = missing_configuration();
  if (missing.length > 0) {
    console.error(`[quarterly-spine-export] missing configuration: ${missing.join(", ")}`);
    return 2;
  }
  // Imported after the check: the server modules read the environment on load.
  const { run_scheduled_quarterly_export } = await import("../server/quarterly-export-cron");
  try {
    const result = await run_scheduled_quarterly_export();
    console.log("[quarterly-spine-export]", JSON.stringify(result));
    return 0;
  } catch (error) {
    console.error(
      "[quarterly-spine-export] export failed:",
      error instanceof Error ? error.message : String(error),
    );
    return 1;
  }
}

main().then(
  code => process.exit(code),
  error => {
    console.error("[quarterly-spine-export] unexpected error:", error);
    process.exit(1);
  },
);
