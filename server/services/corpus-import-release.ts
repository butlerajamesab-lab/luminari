import { getPool } from "../db";

/**
 * A finished import waits here until a person has compared its values with the
 * corrections already live. The page view v_lighthouse_civic_object_current_v1
 * reads only 'completed' imports, so a waiting import changes no page.
 */
export const import_waiting_for_check = "waiting_for_check";

const corpus_engine = "fresh_corpus_reconciliation_v%";
const importer_engines = [corpus_engine, "fresh_state_enrichment_reconciliation_v%"];

export type corpus_import_release_receipt = {
  run_id: string;
  engine_version: string;
  status: string;
  completed_at: Date | string | null;
  release_log: Array<Record<string, unknown>>;
};

type release_step = { run_id: string; changed_by: string; note: string };

const receipt_columns = `run_id::text,engine_version,status,completed_at,
       result_json->'release_log' as release_log`;

/** The log is append-only: an undo adds an entry and never removes the release. */
const append_log = (action: string, replaced_run_ids: string) => `result_json || jsonb_build_object('release_log',
       coalesce(result_json->'release_log','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
         'action','${action}','changed_by',$2::text,'note',$3::text,'changed_at',now(),
         'replaced_run_ids',${replaced_run_ids})))`;

async function explain_refusal(run_id: string, step: string): Promise<never> {
  const found = await getPool().query(
    `select status from public.luminari_corpus_rebuild_run_v1 where run_id=$1::uuid`, [run_id]);
  throw new Error(`corpus_import_${step}_refused:${found.rows[0]?.status ?? "not_found"}`);
}

/**
 * Lets the live pages read a checked import. completed_at keeps the time the import finished.
 *
 * The page view keeps every released import and joins two rows only when their
 * candidate_hash matches. The hash covers the corrected wording and the source
 * file's contents, so a corrected row, or any row from a changed file, would
 * show beside its older copy. replace_earlier_imports takes all the earlier
 * corpus imports off the pages together. Taking off only some of them would
 * bring back copies the newer ones were hiding. It also takes off entries that
 * only an earlier import has, so compare first and choose.
 */
export async function release_checked_corpus_import(
  input: release_step & { replace_earlier_imports: boolean },
): Promise<corpus_import_release_receipt> {
  const result = await getPool().query(`
    with checked as (
      select run_id from public.luminari_corpus_rebuild_run_v1
       where run_id=$1::uuid and status=$4 and engine_version like any($5::text[])
         and (not $6::boolean or engine_version like $7)
       for update
    ), replaced as (
      update public.luminari_corpus_rebuild_run_v1
         set result_json=result_json || jsonb_build_object('superseded_by_run_id',$1::text)
       where $6::boolean and exists(select 1 from checked)
         and run_id<>$1::uuid and status='completed' and engine_version like $7
         and not result_json ? 'superseded_by_run_id'
      returning run_id
    )
    update public.luminari_corpus_rebuild_run_v1
       set status='completed',
           result_json=${append_log("released", "(select coalesce(jsonb_agg(run_id order by run_id),'[]'::jsonb) from replaced)")}
     where run_id=(select run_id from checked)
    returning ${receipt_columns}`,
  [input.run_id, input.changed_by, input.note, import_waiting_for_check, importer_engines,
    input.replace_earlier_imports, corpus_engine]);
  return result.rows[0] ?? explain_refusal(input.run_id, "release");
}

/**
 * Takes a released import off the live pages and brings back the imports it
 * replaced, so the pages read what they read before the release. It refuses an
 * import that never waited here, so it can't take down one of the older ones.
 */
export async function undo_corpus_import_release(input: release_step): Promise<corpus_import_release_receipt> {
  const result = await getPool().query(`
    with released as (
      select run_id from public.luminari_corpus_rebuild_run_v1
       where run_id=$1::uuid and status='completed' and engine_version like any($5::text[])
         and result_json#>>'{release_log,-1,action}'='released'
         and not result_json ? 'superseded_by_run_id'
       for update
    ), restored as (
      update public.luminari_corpus_rebuild_run_v1
         set result_json=result_json - 'superseded_by_run_id'
       where exists(select 1 from released) and result_json->>'superseded_by_run_id'=$1::text
      returning run_id
    )
    update public.luminari_corpus_rebuild_run_v1
       set status=$4, result_json=${append_log("release_undone", "(select coalesce(jsonb_agg(run_id order by run_id),'[]'::jsonb) from restored)")}
     where run_id=(select run_id from released)
    returning ${receipt_columns}`,
  [input.run_id, input.changed_by, input.note, import_waiting_for_check, importer_engines]);
  return result.rows[0] ?? explain_refusal(input.run_id, "undo");
}
