#!/usr/bin/env node
// Run from the repo with its dependencies installed. Use read-only database URLs:
// ROSETTA_CANARY_DATABASE_URL and LIGHTHOUSE_CANARY_DATABASE_URL.
// Exit 0 = evidence collected, 1 = evidence unavailable. Inspect `status` for readiness.
import pg from "pg";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const rosettaSql = `
  with platform as materialized (select public.rosetta_current_target_v1() as identity)
  select p.identity->>'ruleset_version' as ruleset_version,
         p.identity->>'selected_at' as selected_at,
         p.identity->>'ruleset_sha256' as ruleset_sha256,
         p.identity->>'read_contract_sha256' as read_contract_sha256,
         p.identity as platform_identity,
         coalesce(sample.results, '[]'::jsonb) as recent_results
    from platform p
    left join lateral (
      select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.source_content_id) as results
        from (
          select d.source_content_id, d.source_content_hash, d.ruleset_sha256, d.outcome,
                 c.source_document_id, c.source_metadata->>'docket_source_document_key' as source_key,
                 c.source_content_hash as stored_content_hash, c.source_identity_hash, c.source_byte_hash,
                 d.reason, d.unit_count, d.section_count, d.layer_counts, d.created_at,
                 (select count(*)::int from rosetta_rule_out.decomposition_unit u
                    where u.source_content_id=d.source_content_id and u.ruleset_version=d.ruleset_version) as actual_units,
                 (select count(*)::int from rosetta_rule_out.decomposition_unit u
                    where u.source_content_id=d.source_content_id and u.ruleset_version=d.ruleset_version
                      and exists (select 1 from rosetta_rule_out.markup_event m
                        where m.source_content_id=u.source_content_id and m.ruleset_version=u.ruleset_version
                          and m.kind='delete' and m.status='proven'
                          and m.raw_start<u.raw_end and m.raw_end>u.raw_start)) as deletion_marked_units
            from rosetta_rule_out.decomposition d
            left join public.source_document_content c using (source_content_id)
           where d.ruleset_version = p.identity->>'ruleset_version'
           order by d.created_at desc, d.source_content_id
           limit 100
        ) d
    ) sample on true
   where p.identity is not null
`;

const lighthouseSql = `
  select
    (select count(*)::int from public.civic_genome_rosetta_generation_binding) generation_bindings,
    (select count(*)::int from public.civic_genome_assembly_run) assemblies,
    (select count(*)::int from public.civic_genome_prism_verification_queue) prism_jobs,
    (select count(*)::int from public.civic_genome_prism_verification_run) prism_runs,
    (select count(*)::int from public.civic_genome_prism_verification_binding) prism_bindings
`;


const cohortSql = `
  with expected as (
    select * from jsonb_to_recordset($1::jsonb) as x(
      source_content_id uuid, source_key text, source_document_id bigint,
      source_content_hash text, source_identity_hash text, ruleset_sha256 text, ruleset_version text
    )
  )
  select e.source_content_id::text, e.source_key, e.source_document_id,
         e.source_content_hash, e.ruleset_version, e.ruleset_sha256,
         match.version_count, match.version_ids, match.generation_binding_count,
         match.assembly_count, match.prism_run_count, match.prism_binding_count
    from expected e
    cross join lateral (
      select count(*)::int as version_count,
             coalesce(jsonb_agg(v.bill_version_id order by v.bill_version_id),'[]'::jsonb) as version_ids,
             coalesce(sum((select count(*) from public.civic_genome_rosetta_generation_binding g
               where g.genome_bill_id=v.genome_bill_id
                 and g.source_document_id=e.source_document_id
                 and g.source_content_hash=e.source_content_hash
                 and g.source_identity_hash=e.source_identity_hash
                 and g.rosetta_rule_set_version=e.ruleset_version
                 and g.rosetta_rule_manifest_hash=e.ruleset_sha256)),0)::int as generation_binding_count,
             count(a.assembly_run_id)::int as assembly_count,
             count(pr.verification_run_id)::int as prism_run_count,
             coalesce(sum((select count(*) from public.civic_genome_prism_verification_binding b
               where b.assembly_run_id=pr.assembly_run_id
                 and b.genome_bill_id=v.genome_bill_id
                 and b.source_document_id=e.source_document_id
                 and b.extraction_run_id=v.rosetta_extraction_run_id
                 and b.prism_verification_receipt_id is not null)),0)::int as prism_binding_count
        from public.civic_genome_bill_version v
        left join public.civic_genome_assembly_run a
          on a.assembly_run_id=v.assembly_run_id and a.genome_bill_id=v.genome_bill_id
         and a.source_document_id=e.source_document_id
         and a.extraction_run_id=v.rosetta_extraction_run_id
         and a.rosetta_source_content_hash=e.source_content_hash
         and a.rosetta_source_identity_hash=e.source_identity_hash
         and a.rosetta_rule_set_version=e.ruleset_version
         and a.rosetta_rule_manifest_hash=e.ruleset_sha256
         and a.run_status='completed'
        left join public.civic_genome_prism_verification_run pr
          on pr.verification_run_id=v.prism_verification_run_id
         and pr.assembly_run_id=a.assembly_run_id and pr.genome_bill_id=v.genome_bill_id
         and pr.source_document_id=e.source_document_id
         and pr.extraction_run_id=v.rosetta_extraction_run_id
       where v.source_document_key=e.source_key
         and v.rosetta_source_document_id=e.source_document_id
         and v.receipt_json->>'source_content_hash'=e.source_content_hash
    ) match
   order by e.source_content_id
`;

// This is an identity-linked inventory, not proof of exact extraction-run or
// output digest parity. Decomposition rows do not expose the Genome run ID.
export function cohortInputs(target) {
  return (target?.recent_results ?? []).filter(row =>
    row.source_key && row.source_document_id && row.source_identity_hash &&
    row.source_content_hash === row.stored_content_hash &&
    row.ruleset_sha256 === target.ruleset_sha256 &&
    row.outcome === "decomposed"
  ).map(row => ({
    source_content_id:row.source_content_id, source_key:row.source_key,
    source_document_id:row.source_document_id, source_content_hash:row.source_content_hash,
    source_identity_hash:row.source_identity_hash, ruleset_sha256:row.ruleset_sha256,
    ruleset_version:target.ruleset_version,
  }));
}

async function readSnapshot(envKey, query, params = [], all = false) {
  const connectionString = process.env[envKey]?.trim();
  if (!connectionString) throw new Error(`Missing ${envKey}`);
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");
    const rows = (await client.query(query, params)).rows;
    return all ? rows : rows[0];
  } finally {
    await client.end();
  }
}

export function report(target, lighthouse, cohort = []) {
  if (!target?.ruleset_version || !target.ruleset_sha256 || !target.read_contract_sha256) {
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
  // Never infer an old defect merely from a producer name, nor infer a
  // passing reader from its fingerprint. Independent marked-document proof
  // is still required; this inventory only establishes whether it is exercised.
  const identity = target.platform_identity;
  const sha = x => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
  if (identity?.contract !== "rosetta-rule-runtime-target-v1" ||
      identity.identity_valid !== true || identity.engine_identity_valid !== true ||
      identity.read_identity_valid !== true || identity.read_contract_configured !== true ||
      identity.ruleset_version !== target.ruleset_version ||
      !sha(identity.ruleset_sha256) || identity.ruleset_sha256 !== target.ruleset_sha256 ||
      identity.installed_ruleset_sha256 !== identity.ruleset_sha256 ||
      !sha(identity.read_contract_sha256) || identity.read_contract_sha256 !== target.read_contract_sha256 ||
      identity.installed_read_contract_sha256 !== identity.read_contract_sha256) {
    blockers.push("ROSETTA_PLATFORM_IDENTITY_UNATTESTED");
  }
  const deletionMarkedUnits = decomposed.reduce((n, row) => n + row.deletion_marked_units, 0);
  if (decomposed.some(row => row.actual_units !== row.unit_count)) blockers.push("ROSETTA_UNIT_COUNT_MISMATCH");
  blockers.push(deletionMarkedUnits === 0 ? "ROSETTA_DELETION_READER_UNEXERCISED" : "ROSETTA_DELETION_READER_INDEPENDENT_PROOF_REQUIRED");
  if (!lighthouse.generation_bindings) blockers.push("NO_GENOME_GENERATION_BINDINGS");
  if (!lighthouse.assemblies) blockers.push("NO_GENOME_ASSEMBLIES");
  if (!lighthouse.prism_jobs) blockers.push("NO_PRISM_QUEUE_INPUT");
  if (!lighthouse.prism_runs) blockers.push("NO_PRISM_VERIFICATION_RUNS");
  if (!lighthouse.prism_bindings) blockers.push("NO_PRISM_VERIFICATION_BINDINGS");
  if (cohort.length !== decomposed.length) blockers.push("COHORT_SOURCE_IDENTITY_INCOMPLETE");
  if (cohort.some(row => row.version_count !== 1)) blockers.push("COHORT_VERSION_CARDINALITY_MISMATCH");
  if (cohort.some(row => row.generation_binding_count !== 1)) blockers.push("COHORT_GENERATION_BINDING_MISSING_OR_AMBIGUOUS");
  if (cohort.some(row => row.assembly_count !== 1)) blockers.push("COHORT_ASSEMBLY_MISSING_OR_AMBIGUOUS");
  if (cohort.some(row => row.prism_run_count !== 1 || row.prism_binding_count === 0)) blockers.push("COHORT_PRISM_RETURN_UNVERIFIED");
  blockers.push("EXACT_EXECUTION_OUTPUT_DIGEST_PROOF_REQUIRED");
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
      deletion_marked_units: deletionMarkedUnits,
      units: decomposed.reduce((count, row) => count + row.unit_count, 0),
      sections: decomposed.reduce((count, row) => count + row.section_count, 0),
    },
    lighthouse_global_counts: lighthouse,
    cohort_identity_observations: cohort,
    cohort_authority: "metadata_only_not_execution_or_verification_proof",
    distributed_snapshot: false,
    blockers,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {

try {
  const [target, lighthouse] = await Promise.all([
    readSnapshot("ROSETTA_CANARY_DATABASE_URL", rosettaSql),
    readSnapshot("LIGHTHOUSE_CANARY_DATABASE_URL", lighthouseSql),
  ]);
  const inputs = cohortInputs(target);
  const cohort = inputs.length ? await readSnapshot(
    "LIGHTHOUSE_CANARY_DATABASE_URL", cohortSql, [JSON.stringify(inputs)], true
  ) : [];
  console.log(JSON.stringify(report(target, lighthouse, cohort), null, 2));
} catch (error) {
  console.error(JSON.stringify({
    status: "EVIDENCE_UNAVAILABLE",
    error_code: error instanceof Error ? error.code ?? "CANARY_READ_FAILED" : "CANARY_READ_FAILED",
    missing_configuration: ["ROSETTA_CANARY_DATABASE_URL", "LIGHTHOUSE_CANARY_DATABASE_URL"]
      .filter(key => !process.env[key]?.trim()),
  }));
  process.exitCode = 1;
}
}
