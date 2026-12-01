#!/usr/bin/env node
// Run from the repo with its dependencies installed. Use read-only database URLs:
// ROSETTA_CANARY_DATABASE_URL and LIGHTHOUSE_CANARY_DATABASE_URL.
// Exit 0 = evidence collected, 1 = evidence unavailable. Inspect `status` for readiness.
import pg from "pg";

const rosettaSql = `
  select t.ruleset_version, t.selected_at, e.enabled, e.ruleset_sha256,
         e.unit_reader_function, e.read_contract_sha256,
         coalesce(sample.results, '[]'::jsonb) as recent_results
    from rosetta_rule_runtime.current_execution_target t
    left join rosetta_rule_runtime.engine_registry e using (ruleset_version)
    left join lateral (
      select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.source_content_id) as results
        from (
          select source_content_id, source_content_hash, ruleset_sha256, outcome,
                 reason, unit_count, section_count, layer_counts, created_at
            from rosetta_rule_out.decomposition
           where ruleset_version = t.ruleset_version
           order by created_at desc, source_content_id
           limit 100
        ) d
    ) sample on true
   where t.singleton
`;

const lighthouseSql = `
  select
    (select count(*)::int from public.civic_genome_rosetta_generation_binding) generation_bindings,
    (select count(*)::int from public.civic_genome_assembly_run) assemblies,
    (select count(*)::int from public.civic_genome_prism_verification_queue) prism_jobs,
    (select count(*)::int from public.civic_genome_prism_verification_run) prism_runs,
    (select count(*)::int from public.civic_genome_prism_verification_binding) prism_bindings
`;

async function readSnapshot(envKey, query) {
  const connectionString = process.env[envKey]?.trim();
  if (!connectionString) throw new Error(`Missing ${envKey}`);
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");
    return (await client.query(query)).rows[0];
  } finally {
    await client.end();
  }
}

function report(target, lighthouse) {
  if (!target?.enabled || !target.ruleset_sha256 || !target.read_contract_sha256 ||
      !target.unit_reader_function) {
    return { status: "ROSETTA_TARGET_UNAVAILABLE", lighthouse_global_counts: lighthouse };
  }

  const matching = target.recent_results.filter(row => row.ruleset_sha256 === target.ruleset_sha256);
  const decomposed = matching.filter(row => row.outcome === "decomposed");
  // Layer tags convey structural observations. Canonical objects require their own evidence.
  const layers = Object.fromEntries(["H", "W", "A", "O", "D"].map(layer => [
    layer, decomposed.reduce((count, row) => count + (row.layer_counts?.[layer] ?? 0), 0),
  ]));
  const blockers = [];
  if (matching.length !== target.recent_results.length) blockers.push("ROSETTA_RULESET_HASH_MISMATCH");
  if (!decomposed.length) blockers.push("NO_SELECTED_RULESET_DECOMPOSITIONS");
  // Rosetta #401 documents the deletion-aware reader defect. A new selection
  // still requires independent reader and canonical handoff evidence.
  if (["rosetta-rule-ref-v17", "rosetta-rule-ref-v18"].includes(target.ruleset_version)) {
    blockers.push("ROSETTA_DELETION_AWARE_READER_P1");
  }
  if (!lighthouse.generation_bindings) blockers.push("NO_GENOME_GENERATION_BINDINGS");
  if (!lighthouse.assemblies) blockers.push("NO_GENOME_ASSEMBLIES");
  if (!lighthouse.prism_jobs) blockers.push("NO_PRISM_QUEUE_INPUT");
  if (!lighthouse.prism_runs) blockers.push("NO_PRISM_VERIFICATION_RUNS");
  if (!lighthouse.prism_bindings) blockers.push("NO_PRISM_VERIFICATION_BINDINGS");
  blockers.push("CANONICAL_FIVE_LAYER_HANDOFF_UNVERIFIED");

  const { recent_results, ...selection } = target;
  return {
    status: "HANDOFF_UNVERIFIED",
    selected_rosetta_target: selection,
    rosetta_recent_sample: {
      limit: 100,
      observed: recent_results.length,
      decomposed: decomposed.length,
      outcomes: Object.fromEntries([...new Set(matching.map(row => row.outcome))].sort()
        .map(outcome => [outcome, matching.filter(row => row.outcome === outcome).length])),
      structural_layer_tag_counts: layers,
      units: decomposed.reduce((count, row) => count + row.unit_count, 0),
      sections: decomposed.reduce((count, row) => count + row.section_count, 0),
    },
    lighthouse_global_counts: lighthouse,
    blockers,
  };
}

try {
  const [target, lighthouse] = await Promise.all([
    readSnapshot("ROSETTA_CANARY_DATABASE_URL", rosettaSql),
    readSnapshot("LIGHTHOUSE_CANARY_DATABASE_URL", lighthouseSql),
  ]);
  console.log(JSON.stringify(report(target, lighthouse), null, 2));
} catch (error) {
  console.error(JSON.stringify({
    status: "EVIDENCE_UNAVAILABLE",
    error_code: error instanceof Error ? error.code ?? "CANARY_READ_FAILED" : "CANARY_READ_FAILED",
    missing_configuration: ["ROSETTA_CANARY_DATABASE_URL", "LIGHTHOUSE_CANARY_DATABASE_URL"]
      .filter(key => !process.env[key]?.trim()),
  }));
  process.exitCode = 1;
}
