import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { expect, it } from "vitest";

it("preserves manifest and retained-copy behavior while eliminating duplicate-link no-op writes", async () => {
  const db = new PGlite({extensions:{pgcrypto}});
  try {
    await db.exec("create extension pgcrypto; create role anon; create role authenticated; create role service_role; create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz,updated_at timestamptz);");
    for(const file of ["20260811204240_fresh_corpus_reconciliation_v1.sql","20260815073049_fresh_corpus_continuous_manifest_v2.sql","20260914033026_corpus_retained_copy_resolution.sql"]) {
      await db.exec(readFileSync("supabase/migrations/"+file,"utf8"));
    }
    const bucket="State Enriched Registry bucket";
    const key=(name:string)=>bucket+"/"+name;
    for(const name of ["a.docx","b.docx","c.docx","d.docx"]) await db.query("insert into storage.objects values($1,$2,$3,now(),now())",[bucket,name,{size:5,eTag:name,mimetype:"application/docx"}]);
    const sync=()=>db.query("select sync_luminari_corpus_source_manifest_v2() as receipt");
    await sync();
    await db.query("update luminari_corpus_source_artifact_v1 set content_sha256=$1 where object_name in ('a.docx','b.docx','c.docx')",["a".repeat(64)]);
    await sync();
    const state=async()=>(await db.query("select to_jsonb(a)-'observed_at' as record from luminari_corpus_source_artifact_v1 a order by artifact_key")).rows;
    const before=await state();
    const originalIdentity=(await db.query("select oid::text,proacl::text,proowner::text,proconfig::text from pg_proc where oid=\'public.sync_luminari_corpus_source_manifest_v2()\'::regprocedure")).rows;
    await db.exec("create table duplicate_write_audit(key text,old_link text,new_link text); create function audit_duplicate_write() returns trigger language plpgsql as $$begin insert into duplicate_write_audit values(new.artifact_key,old.exact_duplicate_of,new.exact_duplicate_of); return new; end$$; create trigger audit_duplicate_write after update of exact_duplicate_of on luminari_corpus_source_artifact_v1 for each row execute function audit_duplicate_write();");
    await sync();
    expect(Number((await db.query("select count(*) n from duplicate_write_audit")).rows[0]!.n)).toBe(7);
    await db.exec("truncate duplicate_write_audit");
    await db.exec(readFileSync("supabase/migrations/20261129045800_corpus_manifest_duplicate_noop_v1.sql","utf8"));
    expect((await db.query("select oid::text,proacl::text,proowner::text,proconfig::text from pg_proc where oid=\'public.sync_luminari_corpus_source_manifest_v2()\'::regprocedure")).rows).toEqual(originalIdentity);
    await sync();
    expect(await state()).toEqual(before);
    expect(Number((await db.query("select count(*) n from duplicate_write_audit")).rows[0]!.n)).toBe(0);
    // Physically missing canonical source remains logically available through an exact retained copy.
    await db.exec("delete from storage.objects where name='a.docx'");
    await sync();
    expect((await db.query("select retained_artifact_key,storage_resolution from resolve_luminari_corpus_storage_artifact_v1($1)",[key("a.docx")])).rows[0]).toMatchObject({retained_artifact_key:key("b.docx"),storage_resolution:"retained_exact_copy"});
    expect((await db.query("select artifact_key,exact_duplicate_of from luminari_corpus_source_artifact_v1 order by artifact_key")).rows).toEqual([
      {artifact_key:key("a.docx"),exact_duplicate_of:key("b.docx")},{artifact_key:key("b.docx"),exact_duplicate_of:null},{artifact_key:key("c.docx"),exact_duplicate_of:key("b.docx")},{artifact_key:key("d.docx"),exact_duplicate_of:null}]);
    await db.exec("truncate duplicate_write_audit");
    await sync();
    expect(Number((await db.query("select count(*) n from duplicate_write_audit")).rows[0]!.n)).toBe(0);
    // Reset stale pointers when content changes or a hash is invalidated.
    await db.exec("update storage.objects set metadata=jsonb_set(metadata,'{eTag}','\"new-generation\"') where name='c.docx'");
    await sync();
    expect((await db.query("select content_sha256,exact_duplicate_of from luminari_corpus_source_artifact_v1 where object_name='c.docx'")).rows[0]).toEqual({content_sha256:null,exact_duplicate_of:null});
    expect((await db.query("select has_function_privilege('anon','sync_luminari_corpus_source_manifest_v2()','execute') anon,has_function_privilege('authenticated','sync_luminari_corpus_source_manifest_v2()','execute') authenticated,has_function_privilege('service_role','sync_luminari_corpus_source_manifest_v2()','execute') service_role")).rows[0]).toEqual({anon:false,authenticated:false,service_role:true});
    // Compare the new guard against the already installed duplicate-noop implementation.
    // Keep each branch in a transaction so missing-observation timestamps share now().
    await db.exec("begin");
    await db.exec("delete from storage.objects where name='d.docx'");
    const baselineReceipt=(await sync()).rows[0]!.receipt as Record<string,unknown>;
    const baselineState=await state();
    await db.exec("rollback");
    await db.exec(readFileSync("supabase/migrations/20261129100300_corpus_resolver_physical_missing_v1.sql","utf8"));
    expect((await db.query("select oid::text,proacl::text,proowner::text,proconfig::text from pg_proc where oid='public.sync_luminari_corpus_source_manifest_v2()'::regprocedure")).rows).toEqual(originalIdentity);
    await db.exec("begin");
    await db.exec("delete from storage.objects where name='d.docx'");
    const candidateReceipt=(await sync()).rows[0]!.receipt as Record<string,unknown>;
    const candidateState=await state();
    const stableReceipt=({synced_at,...receipt}:Record<string,unknown>)=>receipt;
    const stableState=(rows:unknown[])=>rows.map(row=>{
      const record=(row as {record:Record<string,unknown>}).record;
      const {storage_missing_observed_at,...rest}=record;
      const {storage_missing_observed_at:missing_meta,...metadata}=rest.metadata as Record<string,unknown>;
      return {...rest,metadata};
    });
    expect(stableReceipt(candidateReceipt)).toEqual(stableReceipt(baselineReceipt));
    expect(stableState(candidateState)).toEqual(stableState(baselineState));
    expect(candidateReceipt.newly_missing_artifacts).toBe(1);
    expect((await db.query("select object_name,storage_state,storage_missing_observed_at is not null as observed_missing from luminari_corpus_source_artifact_v1 where object_name in ('a.docx','d.docx') order by object_name")).rows).toEqual([
      {object_name:"a.docx",storage_state:"active",observed_missing:false},
      {object_name:"d.docx",storage_state:"missing",observed_missing:true}
    ]);
    expect((await db.query("select retained_artifact_key from resolve_luminari_corpus_storage_artifact_v1($1)",[key("a.docx")])).rows[0]).toEqual({retained_artifact_key:key("b.docx")});
    expect((await db.query("select count(*)::int n from resolve_luminari_corpus_storage_artifact_v1($1)",[key("d.docx")])).rows[0]).toEqual({n:0});
    expect((await sync()).rows[0]!.receipt).toMatchObject({newly_missing_artifacts:0});
    await db.exec("rollback");
  } finally { await db.close(); }
}, 30000);
