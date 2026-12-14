import { createHash } from "node:crypto";
import { getPool } from "../db";
import { get_current_rosetta_live_detail, type current_rosetta_live_detail } from "../current-law-rosetta-live";
import {
  admit_v12_live_detail,
  resolve_v12_source_content,
  v12_output_sha256,
  type v12_genome_binding,
} from "../civic-genome-rosetta-v12-admission";
import { issue_independent_certification, INDEPENDENT_CERTIFIER } from "../civic-genome-rosetta-independent-certification";

/**
 * Genome contract assembly (2026-12-13 design fix).
 *
 * Replaces "equal to the pinned generation" with "proved against an accepted
 * contract". Engine-agnostic: any Rosetta generation whose selected output
 * passes source-bound recomputation and names an accepted layer + handoff
 * contract may assemble. It writes only three things, in one transaction:
 * an assembly run, scoreless traits, and the bill-version link. The database
 * re-checks the same proof (civic_genome_rosetta_contract_admitted_v1) and
 * refuses anything else, so this module is not the gate; it is a writer that
 * the gate can verify.
 *
 * No scores. A trait is written only for a fact: a unit Rosetta decomposed,
 * whose text is the exact source slice, on a layer the accepted contract
 * names. confidence_score stays NULL. A unit whose layer is outside the
 * accepted contract (today: R, because the active contract is five layers)
 * is not written; it is listed in the run's coverage as held with a reason.
 *
 * The legacy publication quarantine (civic-genome-rosetta-publication-quarantine)
 * is not opened or bypassed by an environment switch: its own reopen condition is
 * persisted proof, which is what this path records and the database checks.
 */
export const CONTRACT_ASSEMBLY_ENGINE_VERSION = "genome-contract-assembly-v1";
export const CONTRACT_TRAIT_METHODOLOGY = "genome-contract-traits-v1";
export const READ_CONTRACT = "rosetta-rule-live-detail-v1";
export const HANDOFF_CONTRACT = "civic-genome-rosetta-v12-admission-v1";

const LAYER_NAMES: Record<string, string> = {
  H: "HELP", W: "WORKFLOW", A: "ACCOUNTABILITY", O: "OVERRIDES", D: "DEFINITIONS", R: "RULES",
};

export type accepted_contract = { layer_contract: string; handoff_contract: string; layers: string[] };

export type contract_trait = {
  trait_class: string;
  trait_key: string;
  normalized_value: Record<string, unknown>;
  source_object_type: "rosetta_unit";
  source_object_id: string;
  signal_status: "confirmed";
  trait_fingerprint: string;
  content_hash: string;
};

export type contract_trait_plan = {
  extraction_run_id: string;
  output_sha256: string;
  traits: contract_trait[];
  held_units: Array<{ unit_ord: number; layers: string[]; reason: string }>;
  units_without_layer: number;
};

const sha256 = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

/** Pure. Same detail + contract gives the same plan, byte for byte. */
export function plan_contract_traits(
  detail: current_rosetta_live_detail,
  contract: accepted_contract,
): contract_trait_plan {
  const output_sha256 = v12_output_sha256(detail);
  const source_content_id = detail.source.source_content_id.toLowerCase();
  const extraction_run_id = `rosetta-live:${source_content_id}:${output_sha256}`;
  const accepted = new Set(contract.layers);
  const text = detail.source.source_text;
  const traits: contract_trait[] = [];
  const held_units: contract_trait_plan["held_units"] = [];
  let units_without_layer = 0;
  for (const unit of detail.units) {
    if (text.slice(unit.raw_start, unit.raw_end) !== unit.raw_text) {
      throw new Error("contract_assembly_unit_slice_mismatch");
    }
    if (!unit.layers.length) { units_without_layer += 1; continue; }
    const outside = unit.layers.filter(layer => !accepted.has(layer));
    if (outside.length) {
      held_units.push({
        unit_ord: unit.unit_ord,
        layers: [...unit.layers],
        reason: `layer_outside_accepted_contract:${outside.join(",")}:${contract.layer_contract}`,
      });
    }
    const content_hash = sha256(unit.raw_text);
    for (const layer of unit.layers.filter(value => accepted.has(value))) {
      const trait_key = `${LAYER_NAMES[layer]}:${unit.unit_ord}`;
      traits.push({
        trait_class: LAYER_NAMES[layer],
        trait_key,
        normalized_value: {
          layer,
          unit_ord: unit.unit_ord,
          section_ord: unit.section_ord,
          kind: unit.kind,
          raw_start: unit.raw_start,
          raw_end: unit.raw_end,
          text: unit.raw_text,
          effective_text: unit.effective_text,
        },
        source_object_type: "rosetta_unit",
        source_object_id: `${source_content_id}:${unit.unit_ord}`,
        signal_status: "confirmed",
        trait_fingerprint: sha256(JSON.stringify([extraction_run_id, trait_key, content_hash])),
        content_hash,
      });
    }
  }
  return { extraction_run_id, output_sha256, traits, held_units, units_without_layer };
}

export type contract_assembly_outcome = {
  bill_version_id: string;
  state: "assembled" | "replayed" | "not_admitted";
  reason: string | null;
  assembly_run_id: string | null;
  trait_count: number;
  held_unit_count: number;
};

type version_row = {
  bill_version_id: string;
  genome_bill_id: string;
  source_document_key: string;
  rosetta_source_document_id: string;
  source_content_hash: string | null;
  assembly_run_id: string | null;
};

/** The run's bill versions: open run-scoped Docket admission rows whose pinned print is still the current leaf. */
export async function list_run_versions(run_id: string): Promise<version_row[]> {
  const result = await getPool().query<version_row>(
    `select v.bill_version_id, v.genome_bill_id, v.source_document_key,
            v.rosetta_source_document_id::text, v.assembly_run_id,
            lower(v.receipt_json->>'source_content_hash') as source_content_hash
       from public.docket_run_scoped_admission a
       join public.civic_genome_bill_version v
         on v.source_bill_id = a.source_bill_id and v.source_document_key = a.source_document_key
       join public.docket_bill_observed_text_leaf leaf
         on leaf.source_bill_id = a.source_bill_id and leaf.source_document_key = a.source_document_key
      where a.run_id = $1 and a.opened_at is not null and a.closed_at is null
      order by v.bill_version_id`,
    [run_id],
  );
  return result.rows;
}

export async function assemble_contract_version(row: version_row): Promise<contract_assembly_outcome> {
  const outcome: contract_assembly_outcome = {
    bill_version_id: row.bill_version_id, state: "not_admitted", reason: null,
    assembly_run_id: row.assembly_run_id, trait_count: 0, held_unit_count: 0,
  };
  if (row.assembly_run_id) { outcome.state = "replayed"; return outcome; }
  if (!row.source_content_hash) { outcome.reason = "source_content_hash_missing"; return outcome; }
  const binding: v12_genome_binding = {
    bill_version_id: row.bill_version_id,
    source_document_key: row.source_document_key,
    rosetta_source_document_id: Number(row.rosetta_source_document_id),
    source_content_hash: row.source_content_hash,
  };
  let detail: current_rosetta_live_detail | null;
  let source;
  try {
    source = await resolve_v12_source_content(binding);
    detail = await get_current_rosetta_live_detail({
      source_content_id: source.source_content_id,
      source_content_hash: source.source_content_hash,
    });
  } catch (error) {
    outcome.reason = error instanceof Error ? error.message : "contract_assembly_read_failed";
    return outcome;
  }
  if (!detail) { outcome.reason = "rosetta_live_detail_absent"; return outcome; }
  if (detail.hold_receipt) { outcome.reason = "rosetta_hold_receipt_present"; return outcome; }
  if (detail.failure_receipts.length) { outcome.reason = "rosetta_failure_receipts_present"; return outcome; }
  if (detail.decomposition?.outcome !== "decomposed") {
    outcome.reason = `rosetta_outcome_${String(detail.decomposition?.outcome ?? "absent")}`;
    return outcome;
  }

  const pool = getPool();
  const contracts = await pool.query<accepted_contract>(
    `select layer_contract, handoff_contract, layers from public.civic_genome_rosetta_accepted_contract_v1
      where handoff_contract = $1 order by accepted_at desc limit 1`,
    [HANDOFF_CONTRACT],
  );
  const contract = contracts.rows[0];
  if (!contract) { outcome.reason = "no_accepted_contract"; return outcome; }

  let certification;
  try {
    certification = issue_independent_certification(source, detail);
    admit_v12_live_detail(binding, source, detail, certification);
  } catch (error) {
    outcome.reason = error instanceof Error ? error.message : "contract_assembly_admission_failed";
    return outcome;
  }
  const plan = plan_contract_traits(detail, contract);
  outcome.held_unit_count = plan.held_units.length;
  if (!plan.traits.length) { outcome.reason = "no_trait_on_accepted_layers"; return outcome; }

  // Exactly the bytes v12_output_sha256 hashes; the database re-hashes them on insert.
  const output_json_text = JSON.stringify({
    decomposition: detail.decomposition,
    sections: detail.sections,
    units: detail.units,
    markup_events: detail.markup_events,
  });
  if (sha256(output_json_text) !== certification.output_sha256) {
    outcome.reason = "contract_assembly_output_text_mismatch";
    return outcome;
  }
  const target = detail.target as Record<string, unknown>;
  const client = await pool.connect();
  try {
    await client.query("begin");
    // A receipt the existing reader already stored for this output is used as it is.
    await client.query(
      `insert into public.civic_genome_rosetta_certification_receipt
         (source_content_id, source_document_id, source_content_hash, ruleset_version, ruleset_sha256,
          output_sha256, certifier, certification_sha256, receipt_json, certified_at)
       values ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::timestamptz)
       on conflict (source_content_id, output_sha256, certifier) do nothing`,
      [certification.source_content_id, certification.source_document_id, certification.source_content_hash,
        certification.ruleset_version, certification.ruleset_sha256, certification.output_sha256,
        INDEPENDENT_CERTIFIER, certification.certification_sha256, JSON.stringify(certification),
        certification.certified_at],
    );
    await client.query(
      `insert into public.civic_genome_rosetta_contract_binding_v1
         (source_content_id, output_sha256, certifier, read_contract, layer_contract, handoff_contract, output_json_text)
       values ($1::uuid,$2,$3,$4,$5,$6,$7)
       on conflict (source_content_id, output_sha256, certifier, layer_contract, handoff_contract) do nothing`,
      [certification.source_content_id, certification.output_sha256, INDEPENDENT_CERTIFIER, READ_CONTRACT,
        contract.layer_contract, contract.handoff_contract, output_json_text],
    );
    const coverage = {
      layer_contract: contract.layer_contract,
      accepted_layers: contract.layers,
      unit_count: detail.units.length,
      units_without_layer: plan.units_without_layer,
      held_units: plan.held_units,
    };
    const run = await client.query<{ assembly_run_id: string }>(
      `insert into public.civic_genome_assembly_run (
         genome_bill_id, source_document_id, extraction_run_id, engine_version, rule_version,
         input_hash, output_hash, verification_state, coverage_json, trait_count,
         malformed_object_count, run_status, completed_at,
         rosetta_engine_version, rosetta_rule_set_version, rosetta_rule_manifest_hash,
         rosetta_source_content_hash, rosetta_output_content_hash, rosetta_source_url, rosetta_source_version
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,0,'completed',now(),$11,$12,$13,$14,$15,$16,$17)
       returning assembly_run_id`,
      [row.genome_bill_id, Number(row.rosetta_source_document_id), plan.extraction_run_id,
        CONTRACT_ASSEMBLY_ENGINE_VERSION, CONTRACT_TRAIT_METHODOLOGY, certification.certification_sha256,
        sha256(JSON.stringify(plan.traits)), plan.held_units.length ? "partial" : "complete",
        JSON.stringify(coverage), plan.traits.length, String(target.ruleset_version),
        certification.ruleset_version, certification.ruleset_sha256, certification.source_content_hash,
        certification.output_sha256, detail.source.source_url, detail.source.source_version],
    );
    const assembly_run_id = run.rows[0].assembly_run_id;
    for (const trait of plan.traits) {
      await client.query(
        `insert into public.civic_genome_trait (
           genome_bill_id, trait_class, trait_key, normalized_value_json, source_object_type,
           source_object_id, extraction_run_id, confidence_score, signal_status, trait_fingerprint,
           methodology_version, source_trace, source_document_id, verification_state,
           engine_version, rule_version, content_hash
         ) values ($1,$2,$3,$4::jsonb,$5,$6,$7,null,$8,$9,$10,$11::jsonb,$12,'certified',$13,$14,$15)`,
        [row.genome_bill_id, trait.trait_class, trait.trait_key, JSON.stringify(trait.normalized_value),
          trait.source_object_type, trait.source_object_id, plan.extraction_run_id, trait.signal_status,
          trait.trait_fingerprint, CONTRACT_TRAIT_METHODOLOGY,
          JSON.stringify({ certification_sha256: certification.certification_sha256, assembly_run_id }),
          Number(row.rosetta_source_document_id), certification.ruleset_version,
          certification.ruleset_sha256, trait.content_hash],
      );
    }
    await client.query(
      `update public.civic_genome_bill_version
          set assembly_run_id = $2, processing_state = 'assembled', updated_at = now()
        where bill_version_id = $1 and assembly_run_id is null`,
      [row.bill_version_id, assembly_run_id],
    );
    await client.query("commit");
    return { ...outcome, state: "assembled", assembly_run_id, trait_count: plan.traits.length };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    outcome.reason = error instanceof Error ? error.message : "contract_assembly_write_failed";
    return outcome;
  } finally {
    client.release();
  }
}
