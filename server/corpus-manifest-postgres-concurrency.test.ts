import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { expect, it } from "vitest";

// Only the explicitly provisioned, disposable GitHub Actions PostgreSQL service.
// Never use DATABASE_URL or a hosted connection, even if supplied by the caller.
const selected = process.env.GITHUB_ACTIONS === "true" ? process.env.SCHEMA_GUARD_DB_URL : undefined;
const test_url = selected ? new URL(selected) : undefined;
if (test_url && (!["postgres:", "postgresql:"].includes(test_url.protocol)
  || !["localhost","127.0.0.1","[::1]"].includes(test_url.hostname)
  || test_url.searchParams.has("host") || test_url.searchParams.has("hostaddr"))) {
  throw new Error("Manifest concurrency test requires isolated loopback PostgreSQL");
}
test_url?.searchParams.delete("options");

it.skipIf(!test_url)("verifies 517 physical artifacts, retained copies and concurrent unchanged scans on PostgreSQL", async () => {
  const db_name = "manifest_test_" + randomUUID().replaceAll("-", "");
  const admin = new Pool({ connectionString: test_url!.toString(), max: 1 });
  const isolated_url = new URL(test_url!.toString());
  isolated_url.pathname = "/" + db_name;
  let pool: Pool | undefined;
  let created = false;
  try {
    await admin.query('CREATE DATABASE "' + db_name + '"');
    created = true;
    pool = new Pool({ connectionString: isolated_url.toString(), max: 3, options: "-c statement_timeout=15000 -c lock_timeout=10000" });
    await pool.query("create extension pgcrypto; create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz,updated_at timestamptz);");
    // Roles exist cluster-wide in the CI fixture; create only if missing.
    // The production functions' role checks must execute without alteration.
    await pool.query(`do $$ begin
      if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
    end $$`);
    for (const file of [
      "20260811204240_fresh_corpus_reconciliation_v1.sql",
      "20260815073049_fresh_corpus_continuous_manifest_v2.sql",
      "20260914033026_corpus_retained_copy_resolution.sql",
      "20261129045800_corpus_manifest_duplicate_noop_v1.sql",
      "20261129100300_corpus_resolver_physical_missing_v1.sql",
    ]) await pool.query(readFileSync("supabase/migrations/" + file, "utf8"));
    await pool.query(`insert into storage.objects select 'State Enriched Registry bucket',
      'Alabama registry-document-'||lpad(n::text,4,'0')||'.docx',
      jsonb_build_object('size',5,'eTag',n::text,'mimetype','application/docx'),now(),now()
      from generate_series(1,608) n`);
    const sync_sql = "select public.sync_luminari_corpus_source_manifest_v2() as receipt";
    await pool.query(sync_sql);
    await pool.query(`update public.luminari_corpus_source_artifact_v1
      set content_sha256=repeat('a',64)
      where object_name <= 'Alabama registry-document-0092.docx'`);
    await pool.query(`delete from storage.objects where name < 'Alabama registry-document-0092.docx'`);
    await pool.query(sync_sql);
    await pool.query("create table manifest_write_audit(key text); create function audit_manifest_write() returns trigger language plpgsql as $$begin insert into manifest_write_audit values(new.artifact_key); return new; end$$; create trigger audit_manifest_write after update on public.luminari_corpus_source_artifact_v1 for each row execute function audit_manifest_write();");
    const before = Date.now();
    const original = (await pool.query(sync_sql)).rows[0].receipt;
    const original_ms = Date.now() - before;
    expect(original).toMatchObject({ storage_objects:517,active_manifest_artifacts:608,new_or_changed_artifacts:0 });
    expect((await pool.query("select count(*)::int n from manifest_write_audit")).rows[0].n).toBe(517);
    await pool.query("truncate manifest_write_audit");
    // Exercise the actual two production migrations, not merely the proposal.
    await pool.query(readFileSync("supabase/migrations/20261129184939_corpus_observation_reader_contract.sql", "utf8"));
    expect((await pool.query("select md5(pg_get_functiondef('public.sync_luminari_corpus_source_manifest_v2()'::regprocedure)) as hash")).rows[0].hash).toBe("0957f39fd538cc287fe90632a0d1e3d3");
    await pool.query(readFileSync("supabase/migrations/20261129190342_corpus_manifest_change_only_writer.sql", "utf8"));
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await a.query("begin");
      const start = Date.now();
      const result = (await a.query(sync_sql)).rows[0].receipt;
      const candidate_ms = Date.now() - start;
      expect(result).toMatchObject({ storage_objects:517,active_manifest_artifacts:608,new_or_changed_artifacts:0 });
      // An unrelated writer must be able to acquire the unchanged artifact
      // row lock while the observation transaction is still open.
      await b.query("begin");
      const lock = await b.query("select artifact_key from public.luminari_corpus_source_artifact_v1 where object_name='Alabama registry-document-0092.docx' for update nowait");
      expect(lock.rows.length).toBe(1);
      await b.query("rollback");
      // Two observations of the same membership must be durable and distinct.
      const second = b.query(sync_sql);
      await a.query("commit");
      expect((await second).rows[0].receipt).toMatchObject({storage_objects:517,active_manifest_artifacts:608});
      expect((await pool.query("select count(*)::int n from manifest_write_audit")).rows[0].n).toBe(0);
      expect((await pool.query("select count(*)::int n from public.luminari_corpus_manifest_membership_v1")).rows[0].n).toBe(1);
      expect((await pool.query("select count(*)::int n from public.luminari_corpus_manifest_observation_v1")).rows[0].n).toBe(2);
      expect((await pool.query("select cardinality(physical_artifact_keys) n from public.luminari_corpus_manifest_membership_v1")).rows[0].n).toBe(517);
      console.log("[ManifestObservationBenchmark]", { original_ms, candidate_ms, original_updates:517, candidate_updates:0 });
    } finally {
      await a.query("rollback").catch(() => undefined);
      await b.query("rollback").catch(() => undefined);
      a.release(); b.release();
    }
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query('DROP DATABASE "' + db_name + '"');
    await admin.end();
  }
}, 90000);
