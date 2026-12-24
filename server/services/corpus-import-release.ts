import { getPool } from "../db";

/**
 * A finished import waits here until a person has compared its values with the
 * corrections already live. The page view v_lighthouse_civic_object_current_v1
 * reads only 'completed' imports, so a waiting import changes no page.
 */
export const import_waiting_for_check = "waiting_for_check";

const importer_engines = [
  "fresh_corpus_reconciliation_v%",
  "fresh_state_enrichment_reconciliation_v%",
];

export type corpus_import_release_receipt = {
  run_id: string;
  engine_version: string;
  status: string;
  completed_at: Date | string | null;
  release_log: Array<Record<string, unknown>>;
};

type release_input = { run_id: string; changed_by: string; note: string };

const receipt_columns = `run_id::text,engine_version,status,completed_at,
       result_json->'release_log' as release_log`;

/** The log is append-only: an undo adds an entry and never removes the release. */
const append_log = `result_json || jsonb_build_object('release_log',
       coalesce(result_json->'release_log','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
         'action',$2::text,'changed_by',$3::text,'note',$4::text,'changed_at',now())))`;

async function explain_refusal(run_id: string, step: string): Promise<never> {
  const found = await getPool().query(
    `select status from public.luminari_corpus_rebuild_run_v1 where run_id=$1::uuid`, [run_id]);
  throw new Error(`corpus_import_${step}_refused:${found.rows[0]?.status ?? "not_found"}`);
}

/** Lets the live pages read a checked import. completed_at keeps the time the import finished. */
export async function release_checked_corpus_import(input: release_input): Promise<corpus_import_release_receipt> {
  const result = await getPool().query(`
    update public.luminari_corpus_rebuild_run_v1
       set status='completed', result_json=${append_log}
     where run_id=$1::uuid and status=$5 and engine_version like any($6::text[])
    returning ${receipt_columns}`,
  [input.run_id, "released", input.changed_by, input.note, import_waiting_for_check, importer_engines]);
  return result.rows[0] ?? explain_refusal(input.run_id, "release");
}

/**
 * Takes a released import off the live pages. The pages then read the imports
 * they read before the release. It refuses an import that never waited here,
 * so it can't take down one of the older imports.
 */
export async function undo_corpus_import_release(input: release_input): Promise<corpus_import_release_receipt> {
  const result = await getPool().query(`
    update public.luminari_corpus_rebuild_run_v1
       set status=$5, result_json=${append_log}
     where run_id=$1::uuid and status='completed' and engine_version like any($6::text[])
       and result_json#>>'{release_log,-1,action}'='released'
    returning ${receipt_columns}`,
  [input.run_id, "release_undone", input.changed_by, input.note, import_waiting_for_check, importer_engines]);
  return result.rows[0] ?? explain_refusal(input.run_id, "undo");
}
