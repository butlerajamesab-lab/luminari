/**
 * Genome contract assembly for one run-scoped Docket admission run.
 * Usage (Lighthouse server shell): npx tsx scripts/genome-contract-assembly.ts <run_id>
 * Writes only what the database contract check admits; prints counts, not adjectives.
 */
import { assemble_contract_version, list_run_versions } from "../server/civic-genome/contract-assembly";

async function main(): Promise<void> {
  const run_id = process.argv[2];
  if (!run_id) throw new Error("usage: genome-contract-assembly.ts <run_id>");
  const versions = await list_run_versions(run_id);
  const outcomes = [];
  for (const version of versions) outcomes.push(await assemble_contract_version(version));
  const by_reason: Record<string, number> = {};
  for (const o of outcomes) if (o.state === "not_admitted") by_reason[o.reason ?? "unknown"] = (by_reason[o.reason ?? "unknown"] ?? 0) + 1;
  console.log(JSON.stringify({
    run_id,
    versions: versions.length,
    assembled: outcomes.filter(o => o.state === "assembled").length,
    replayed: outcomes.filter(o => o.state === "replayed").length,
    not_admitted: outcomes.filter(o => o.state === "not_admitted").length,
    not_admitted_by_reason: by_reason,
    traits_written: outcomes.reduce((n, o) => n + o.trait_count, 0),
    units_held_outside_contract: outcomes.reduce((n, o) => n + o.held_unit_count, 0),
    outcomes,
  }, null, 1));
  process.exit(0);
}
main().catch(error => { console.error(error); process.exit(1); });
