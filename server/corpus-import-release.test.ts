import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const database_boundary = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./db", () => ({ getPool: () => database_boundary }));
import { queueFreshCorpusRebuild, reconcileFreshCorpusAutomatically, runFreshCorpusRebuildBatch } from "./services/fresh-corpus-reconciliation-v1";
import { release_checked_corpus_import, undo_corpus_import_release } from "./services/corpus-import-release";

const migration = (file: string) => readFileSync(`supabase/migrations/${file}`, "utf8");
const enforcement_reader = readFileSync("server/enforcement-pathway-runtime-compat.ts", "utf8");
const footprint_reader = readFileSync("server/routes/corpus-footprint-router.ts", "utf8");
const engine_version = "fresh_corpus_reconciliation_v1.2.7";
const earlier_run = "00000000-0000-4000-8000-000000000001";
const later_run = "00000000-0000-4000-8000-000000000002";
const oldest_run = "00000000-0000-4000-8000-000000000000";
const by = { changed_by: "user:1", note: "values compared" };
const beside = { ...by, replace_earlier_imports: false };
const replacing = { ...by, replace_earlier_imports: true };
let database: PGlite;

async function live_rows() {
  return (await database.query<{ object_ref: string; phone: string }>(
    "select object_ref,phone from public.v_lighthouse_civic_object_current_v1 order by object_ref")).rows;
}
async function run_status(run_id: string) {
  return (await database.query<{ status: string }>(
    "select status from public.luminari_corpus_rebuild_run_v1 where run_id=$1", [run_id])).rows[0].status;
}
async function add_run(run_id: string, status: string, completed_at: string, phone: string, place = "1", hash = "a") {
  await database.query(`insert into public.luminari_corpus_rebuild_run_v1(run_id,engine_version,status,completed_at)
    values($1,$2,$3,$4) on conflict do nothing`, [run_id, engine_version, status, completed_at]);
  await database.query(`insert into public.luminari_corpus_candidate_v1(candidate_key,run_id,artifact_key,candidate_type,source_locator,parser_version,candidate_hash,source_content_sha256,jurisdiction_resolution_state,candidate_state,payload,created_at)
    values($1::text,$2,'bucket/file','resource','row:'||$5::text,'p',repeat($6::text,64),repeat('b',64),'content_consistent','identity_bound',jsonb_build_object('phone',$3::text),$4)`,
  [`key_${run_id.slice(-1)}_${place}`, run_id, phone, completed_at, place, hash]);
  await database.query(`insert into public.luminari_civic_object_reconciliation_v1(object_ref,source_object_type,object_class,target_surface,run_id,artifact_key,source_locator,parser_version,source_content_sha256,source_candidate_hash,candidate_state,jurisdiction_resolution_state,projection_state,has_access_point,source_created_at,name,phone)
    values($1::text,'resource','resource','resources',$2,'bucket/file','row:'||$4::text,'p',repeat('b',64),repeat($5::text,64),'identity_bound','content_consistent','current',true,now(),'Legal help',$3)`,
  [`key_${run_id.slice(-1)}_${place}`, run_id, phone, place, hash]);
}

beforeAll(async () => {
  database = new PGlite({ extensions: { pgcrypto } });
  await database.exec("CREATE EXTENSION pgcrypto; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz,updated_at timestamptz);");
  for (const file of ["20260811204240_fresh_corpus_reconciliation_v1.sql",
    "20260811204938_fresh_corpus_rebuild_artifact_receipts_v1.sql",
    "20260815073049_fresh_corpus_continuous_manifest_v2.sql",
    "20260911201534_batch_existing_substrate_registration.sql", "20260914033026_corpus_retained_copy_resolution.sql"]) {
    await database.exec(migration(file));
  }
  // The real ledger table and the real page view; the overlay view and the
  // binding function it calls are empty stand-ins, not part of this step.
  const ledger = migration("20260816093707_materialize_civic_object_reconciliation_ledger_v1.sql");
  await database.exec(ledger.slice(0, ledger.indexOf("create index if not exists")));
  await database.exec(`create table public.v_luminari_reviewed_source_overlay_current_v1(active_run_id uuid);
    create function public.luminari_action_supporting_bindings_json_v1(text) returns jsonb language sql as $$ select '[]'::jsonb $$;`);
  const view = migration("20260919070543_source_first_civic_current_merge_v1.sql");
  const start = view.indexOf("create or replace view public.v_lighthouse_civic_object_current_v1");
  await database.exec(view.slice(start, view.indexOf(";\n", start) + 1));
  database_boundary.query.mockImplementation(async (sql, parameters) => {
    const result = await database.query(sql, parameters);
    return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
  });
}, 60_000);
afterAll(() => database.close());
beforeEach(async () => {
  await database.exec(`truncate public.luminari_civic_object_reconciliation_v1, public.luminari_corpus_rebuild_run_v1,
    public.luminari_corpus_source_artifact_v1 cascade; truncate storage.objects;
    insert into public.luminari_corpus_source_artifact_v1(artifact_key,bucket_id,object_name,artifact_role,semantic_family)
    values('bucket/file','bucket','file','state_registry_source','registry')`);
});

describe("a finished import waits for a check", () => {
  it("changes no live page until it is released, and the undo returns to the import before it", async () => {
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "corrected number");
    const before = await live_rows();
    expect(before).toEqual([{ object_ref: "key_1_1", phone: "corrected number" }]);

    await add_run(later_run, "waiting_for_check", "2026-12-25T00:00:00Z", "number from the import");
    expect(await live_rows()).toEqual(before);

    const released = await release_checked_corpus_import({ run_id: later_run, ...beside });
    expect(released).toMatchObject({ run_id: later_run, status: "completed" });
    expect(new Date(released.completed_at!).toISOString()).toBe("2026-12-25T00:00:00.000Z");
    expect(await live_rows()).toEqual([{ object_ref: "key_2_1", phone: "number from the import" }]);

    const undone = await undo_corpus_import_release({ run_id: later_run, ...by });
    expect(undone.status).toBe("waiting_for_check");
    expect(undone.release_log.map(entry => entry.action)).toEqual(["released", "release_undone"]);
    expect(undone.release_log[0]).toMatchObject(by);
    expect(await live_rows()).toEqual(before);

    expect((await release_checked_corpus_import({ run_id: later_run, ...beside })).release_log).toHaveLength(3);
  });

  it("refuses to release an unfinished, stopped or failed import, or to take down one that never waited", async () => {
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "corrected number");
    await expect(undo_corpus_import_release({ run_id: earlier_run, ...by })).rejects.toThrow("corpus_import_undo_refused:completed");
    for (const status of ["queued", "running", "stopped", "completed_with_failures"]) {
      await database.query("update public.luminari_corpus_rebuild_run_v1 set status=$1", [status]);
      await expect(release_checked_corpus_import({ run_id: earlier_run, ...replacing })).rejects.toThrow(`corpus_import_release_refused:${status}`);
      expect(await run_status(earlier_run)).toBe(status);
    }
    await expect(release_checked_corpus_import({ run_id: later_run, ...beside })).rejects.toThrow("corpus_import_release_refused:not_found");
  });

  it("shows a corrected row beside its older copy unless the release replaces the earlier imports", async () => {
    // Both earlier imports hold the same row; the newer of them hides the older.
    await add_run(oldest_run, "completed", "2026-08-27T00:00:00Z", "corrected number", "1", "a");
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "corrected number", "1", "a");
    // The new import corrects the wording before it takes the hash, so its hash differs.
    await add_run(later_run, "waiting_for_check", "2026-12-25T00:00:00Z", "corrected number", "1", "c");
    const before = await live_rows();
    expect(before).toHaveLength(1);

    await release_checked_corpus_import({ run_id: later_run, ...beside });
    expect((await live_rows()).map(row => row.object_ref)).toEqual(["key_1_1", "key_2_1"]);
    await undo_corpus_import_release({ run_id: later_run, ...by });
    expect(await live_rows()).toEqual(before);

    const released = await release_checked_corpus_import({ run_id: later_run, ...replacing });
    expect(released.release_log.at(-1)).toMatchObject({ action: "released", replaced_run_ids: [oldest_run, earlier_run] });
    expect((await live_rows()).map(row => row.object_ref)).toEqual(["key_2_1"]);
    const undone = await undo_corpus_import_release({ run_id: later_run, ...by });
    expect(undone.release_log.at(-1)).toMatchObject({ action: "release_undone", replaced_run_ids: [oldest_run, earlier_run] });
    expect(await live_rows()).toEqual(before);
  });

  it("keeps an entry the source no longer has, unless the release replaces the earlier imports", async () => {
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "still in the file", "1", "a");
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "gone from the file", "2", "d");
    await add_run(later_run, "waiting_for_check", "2026-12-25T00:00:00Z", "still in the file", "1", "a");
    const before = await live_rows();

    await release_checked_corpus_import({ run_id: later_run, ...beside });
    expect((await live_rows()).map(row => row.phone)).toEqual(["gone from the file", "still in the file"]);
    await undo_corpus_import_release({ run_id: later_run, ...by });
    await release_checked_corpus_import({ run_id: later_run, ...replacing });
    expect((await live_rows()).map(row => row.phone)).toEqual(["still in the file"]);
    await undo_corpus_import_release({ run_id: later_run, ...by });
    expect(await live_rows()).toEqual(before);
  });

  it("leaves an import that was already replaced as it was", async () => {
    await add_run(oldest_run, "completed", "2026-08-27T00:00:00Z", "older", "1", "a");
    await database.query("update public.luminari_corpus_rebuild_run_v1 set result_json=jsonb_build_object('superseded_by_run_id','by hand')");
    await add_run(later_run, "waiting_for_check", "2026-12-25T00:00:00Z", "newer", "1", "c");
    await release_checked_corpus_import({ run_id: later_run, ...replacing });
    await undo_corpus_import_release({ run_id: later_run, ...by });
    expect((await database.query<any>("select result_json->>'superseded_by_run_id' as replaced_by from public.luminari_corpus_rebuild_run_v1 where run_id=$1", [oldest_run])).rows[0].replaced_by).toBe("by hand");
    expect(await live_rows()).toEqual([]);
  });

  it("does not queue the same import again while one is waiting", async () => {
    await database.exec("truncate public.luminari_corpus_source_artifact_v1 cascade");
    const first = await reconcileFreshCorpusAutomatically({ batchSize: 1, maxBatches: 1 });
    expect(first).toMatchObject({ replay_required: true, status: "finished" });
    expect(await run_status(first.queued!.run_id)).toBe("waiting_for_check");
    const second = await reconcileFreshCorpusAutomatically({ batchSize: 1, maxBatches: 1 });
    expect(second).toMatchObject({ replay_required: false, queued: null, status: "idle" });
  });

  it("does not restart a stopped import or send a live one back to waiting", async () => {
    const run = await queueFreshCorpusRebuild();
    for (const status of ["stopped", "completed"]) {
      await database.query("update public.luminari_corpus_rebuild_run_v1 set status=$2 where run_id=$1", [run.run_id, status]);
      await expect(runFreshCorpusRebuildBatch(run.run_id)).rejects.toThrow(`fresh_corpus_run_not_active:${status}`);
      expect(await run_status(run.run_id)).toBe(status);
    }
  });
});

describe("readers of imported rows", () => {
  it("counts only finished imports in the corpus footprint", async () => {
    const start = footprint_reader.indexOf("select count(*)::bigint as typed_candidates");
    const typed_query = footprint_reader.slice(start, footprint_reader.indexOf("`", start));
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "corrected number");
    await add_run(later_run, "waiting_for_check", "2026-12-25T00:00:00Z", "number from the import");
    expect(Number((await database.query<any>(typed_query)).rows[0].typed_candidates)).toBe(1);
    await release_checked_corpus_import({ run_id: later_run, ...beside });
    expect(Number((await database.query<any>(typed_query)).rows[0].typed_candidates)).toBe(2);
  });

  it("reads an enforcement record from the import its page row came from", async () => {
    const start = enforcement_reader.indexOf("with current_objects as materialized");
    const payload_query = `${enforcement_reader.slice(start, enforcement_reader.indexOf("), source_rows as (", start))}) select payload->>'phone' as phone from candidate_payloads`;
    await add_run(earlier_run, "completed", "2026-11-15T00:00:00Z", "corrected number");
    await add_run(later_run, "waiting_for_check", "2026-12-25T00:00:00Z", "number from the import");
    await database.exec("update public.luminari_civic_object_reconciliation_v1 set object_class='enforcement_pathway'");
    expect((await database.query(payload_query)).rows).toEqual([{ phone: "corrected number" }]);
  });
});

describe("the release step", () => {
  it("is admin-only", () => {
    const router = readFileSync("server/routers/ingestion-control-router.ts", "utf8");
    expect(router).toContain("release_checked_corpus_import: adminProcedure");
    expect(router).toContain("undo_corpus_import_release: adminProcedure");
  });

  it("also holds the state enrichment importer", () => {
    const importer = readFileSync("server/services/fresh-state-enrichment-reconciliation-v1.ts", "utf8");
    expect(importer).toContain("failed?'completed_with_failures':import_waiting_for_check");
  });
});
