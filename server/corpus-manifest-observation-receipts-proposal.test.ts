import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { expect, it } from "vitest";

it("records physical observation once without rewriting unchanged manifest rows", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec("create extension pgcrypto; create role anon; create role authenticated; create role service_role; create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz,updated_at timestamptz);");
    for (const file of [
      "20260811204240_fresh_corpus_reconciliation_v1.sql",
      "20260815073049_fresh_corpus_continuous_manifest_v2.sql",
      "20260914033026_corpus_retained_copy_resolution.sql",
      "20261129045800_corpus_manifest_duplicate_noop_v1.sql",
      "20261129100300_corpus_resolver_physical_missing_v1.sql",
    ]) await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
    const bucket = "State Enriched Registry bucket";
    const key = (name: string) => bucket + "/" + name;
    for (const name of ["a.docx", "b.docx", "c.docx"]) {
      await db.query("insert into storage.objects values($1,$2,$3,now(),now())", [bucket,name,{size:5,eTag:name,mimetype:"application/docx"}]);
    }
    const sync = async () => (await db.query("select public.sync_luminari_corpus_source_manifest_v2() as receipt")).rows[0]!.receipt as Record<string,unknown>;
    await sync();
    await db.query("update public.luminari_corpus_source_artifact_v1 set content_sha256=$1 where object_name in ('a.docx','b.docx')",["a".repeat(64)]);
    await sync();
    const state = async () => (await db.query("select to_jsonb(a)-'observed_at' as record from public.luminari_corpus_source_artifact_v1 a order by artifact_key")).rows;
    const baseline = await state();
    const identity = async () => (await db.query("select oid::text,proacl::text,proowner::text,proconfig::text from pg_proc where oid='public.sync_luminari_corpus_source_manifest_v2()'::regprocedure")).rows;
    const original_identity = await identity();
    await db.exec("create table manifest_write_audit(key text); create function audit_manifest_write() returns trigger language plpgsql as $$begin insert into manifest_write_audit values(new.artifact_key); return new; end$$; create trigger audit_manifest_write after update on public.luminari_corpus_source_artifact_v1 for each row execute function audit_manifest_write();");
    await sync();
    expect((await db.query("select count(*)::int n from manifest_write_audit")).rows[0]!.n).toBe(3);
    await db.exec("truncate manifest_write_audit");
    await db.exec(readFileSync("supabase/proposals/20261129_corpus_manifest_observation_receipts.proposal.sql", "utf8"));
    expect(await identity()).toEqual(original_identity);
    expect(await sync()).toMatchObject({storage_objects:3,new_or_changed_artifacts:0,newly_missing_artifacts:0});
    expect(await state()).toEqual(baseline);
    expect((await db.query("select count(*)::int n from manifest_write_audit")).rows[0]!.n).toBe(0);
    expect((await db.query("select m.physical_artifact_keys from public.luminari_corpus_manifest_observation_v1 o join public.luminari_corpus_manifest_membership_v1 m using(membership_hash)")).rows).toEqual([{physical_artifact_keys:[key("a.docx"),key("b.docx"),key("c.docx")]}]);
    expect((await db.query("select bool_and(public.luminari_corpus_effective_observed_at_v1(a.artifact_key,a.observed_at)=o.observed_at) matches from public.luminari_corpus_source_artifact_v1 a cross join public.luminari_corpus_manifest_observation_v1 o")).rows[0]!.matches).toBe(true);
    await sync();
    expect((await db.query("select count(*)::int n from public.luminari_corpus_manifest_membership_v1")).rows[0]!.n).toBe(1);
    expect((await db.query("select count(*)::int n from public.luminari_corpus_manifest_observation_v1")).rows[0]!.n).toBe(2);
    expect((await db.query("select count(*)::int n from manifest_write_audit")).rows[0]!.n).toBe(0);
    await db.exec("begin");
    await db.exec("delete from storage.objects where name='a.docx'");
    await sync();
    expect((await db.query("select storage_state,metadata->>'storage_resolution' as resolution from public.luminari_corpus_source_artifact_v1 where object_name='a.docx'")).rows[0]).toEqual({storage_state:"active",resolution:"retained_exact_copy"});
    expect((await db.query("select count(*)::int n from public.luminari_corpus_manifest_observation_v1")).rows[0]!.n).toBe(3);
    expect((await db.query("select count(*)::int n from public.luminari_corpus_manifest_membership_v1")).rows[0]!.n).toBe(2);
    await db.exec("rollback");
    expect((await db.query("select count(*)::int n from public.luminari_corpus_manifest_observation_v1")).rows[0]!.n).toBe(2);
    expect((await db.query("select count(*)::int n from public.luminari_corpus_manifest_membership_v1")).rows[0]!.n).toBe(1);
    await db.exec("delete from storage.objects where name='c.docx'");
    expect(await sync()).toMatchObject({newly_missing_artifacts:1});
    expect((await db.query("select storage_state from public.luminari_corpus_source_artifact_v1 where object_name='c.docx'")).rows[0]).toEqual({storage_state:"missing"});
    await db.exec("update storage.objects set metadata=jsonb_set(metadata,'{eTag}','\"changed\"') where name='b.docx'");
    expect(await sync()).toMatchObject({new_or_changed_artifacts:1});
    expect((await db.query("select content_sha256,exact_duplicate_of from public.luminari_corpus_source_artifact_v1 where object_name='b.docx'")).rows[0]).toEqual({content_sha256:null,exact_duplicate_of:null});
    await db.exec("truncate manifest_write_audit");
    await sync();
    expect((await db.query("select count(*)::int n from manifest_write_audit")).rows[0]!.n).toBe(0);
    expect((await db.query("select has_table_privilege('anon','public.luminari_corpus_manifest_membership_v1','SELECT') anon,has_table_privilege('authenticated','public.luminari_corpus_manifest_membership_v1','SELECT') authenticated,has_table_privilege('service_role','public.luminari_corpus_manifest_membership_v1','INSERT') service_insert,has_table_privilege('service_role','public.luminari_corpus_manifest_membership_v1','SELECT') service_read")).rows[0]).toEqual({anon:false,authenticated:false,service_insert:false,service_read:true});
    expect((await db.query("select has_table_privilege('anon','public.luminari_corpus_manifest_observation_v1','SELECT') anon,has_table_privilege('authenticated','public.luminari_corpus_manifest_observation_v1','SELECT') authenticated,has_table_privilege('service_role','public.luminari_corpus_manifest_observation_v1','SELECT') service_read,has_table_privilege('service_role','public.luminari_corpus_manifest_observation_v1','INSERT') service_insert,has_function_privilege('anon','public.luminari_corpus_effective_observed_at_v1(text,timestamptz)','EXECUTE') anon_reader")).rows[0]).toEqual({anon:false,authenticated:false,service_read:true,service_insert:false,anon_reader:false});
  } finally {
    await db.close();
  }
}, 30000);
