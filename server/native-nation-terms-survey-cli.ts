/**
 * Operator command for native-nation-terms-survey.ts. Reads stored pages only;
 * it never contacts a nation's site. Dry run unless --write.
 *
 *   node dist/native-nation-terms-survey.js            (count only, stores nothing)
 *   node dist/native-nation-terms-survey.js --write    (store one row per nation)
 *
 * Prints one summary line. Each --write run is its own survey_run_id; earlier
 * runs are kept.
 */
import "dotenv/config";
import { run_terms_survey } from "./native-nation-terms-survey";

async function main(): Promise<void> {
  const write = process.argv.slice(2).includes("--write");
  const summary = await run_terms_survey({ write });
  console.log(JSON.stringify({ kind: "summary", ...summary }));
}

// Run only as the command itself, so tests can import the module.
if (/native-nation-terms-survey(-cli)?\.(js|ts)$/.test(process.argv[1] ?? "")) {
  main().then(() => process.exit(0)).catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
