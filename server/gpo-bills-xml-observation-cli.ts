/**
 * Operator command for gpo-bills-xml-observation.ts. Dry run unless --write.
 *
 *   node dist/gpo-bills-xml-observation.js            (fetch + hash check only)
 *   node dist/gpo-bills-xml-observation.js --write    (record all 106 in Rosetta)
 *   node dist/gpo-bills-xml-observation.js --packages 119s1353rs,119s3984rs --write
 *
 * One JSON line per package, then one summary line. Every package is tried;
 * the exit code is 1 if any failed. Rerunning is safe: Rosetta returns the
 * stored row for the same bytes ("replayed").
 */
import "dotenv/config";
import {
  GPO_BILLS_XML_PACKAGES,
  record_gpo_bills_xml,
  type gpo_observation_outcome,
} from "./gpo-bills-xml-observation";

export function select_packages(argv: string[]) {
  const index = argv.indexOf("--packages");
  if (index < 0) return GPO_BILLS_XML_PACKAGES;
  const wanted = (argv[index + 1] ?? "").split(",").map(id => id.trim()).filter(Boolean);
  const chosen = GPO_BILLS_XML_PACKAGES.filter(entry => wanted.includes(entry.package_id));
  const unknown = wanted.filter(id => !chosen.some(entry => entry.package_id === id));
  if (wanted.length === 0 || unknown.length > 0) {
    throw new Error(`unknown or missing --packages: ${unknown.join(",")}`);
  }
  return chosen;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const write = argv.includes("--write");
  const packages = select_packages(argv);
  const counts: Partial<Record<gpo_observation_outcome, number>> = {};
  for (const entry of packages) {
    const result = await record_gpo_bills_xml(entry, { write });
    counts[result.outcome] = (counts[result.outcome] ?? 0) + 1;
    console.log(JSON.stringify({ kind: "package", ...result }));
  }
  console.log(JSON.stringify({ kind: "summary", write, packages: packages.length, counts }));
  if ((counts.failed ?? 0) > 0) process.exitCode = 1;
}

// Run only as the command itself, so tests can import the selection.
if (/gpo-bills-xml-observation(-cli)?\.(js|ts)$/.test(process.argv[1] ?? "")) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
