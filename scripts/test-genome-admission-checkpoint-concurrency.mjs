import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";

if (!["localhost","127.0.0.1"].includes(process.env.PGHOST ?? "")
    || process.env.PGDATABASE !== "genome_admission_fixture"
    || process.env.PGUSER !== "postgres"
    || process.env.PGPASSWORD !== "fixture_only"
    || process.env.DATABASE_URL || process.env.LEGISCAN_API_KEY) {
  throw new Error("isolated_local_postgres_fixture_only");
}
const args = ["-X","-qAt","-v","ON_ERROR_STOP=1"];
const query = sql => execFileSync("psql", [...args,"-c",sql], {
  encoding:"utf8", timeout:15000, stdio:["ignore","pipe","pipe"],
}).trim();
const receipt = () => JSON.parse(query(call));
const call = "select public.civic_genome_admission_window_v1('fixture',repeat('a',64),1000000,2,3)";
const state = () => JSON.parse(query(`
  select jsonb_build_object('revision',revision,'sweep',sweep_no,'cursor',cursor_bill_id,
    'calls',(select count(*) from public.fixture_spine_calls),
    'failures',(select count(*) from public.civic_genome_admission_failure_receipt_v1))
    from public.civic_genome_admission_checkpoint_v1
`));
const initial = {revision:0,sweep:0,cursor:null,calls:0,failures:0};

query(`
        create role anon; create role authenticated; create role service_role bypassrls;
        create table public.civic_genome_bill (
          genome_bill_id uuid primary key, structural_dna_json jsonb not null);
        create table public.docket_bill_detail_cache (
          bill_id integer primary key, fetched_at timestamptz, bill jsonb);
        create table public.civic_genome_bill_version (
          genome_bill_id uuid, bill_version_id integer primary key);
        create table public.civic_genome_legislative_version_queue (bill_version_id integer primary key);
        create table public.docket_bill_detail_derived_work_v1 (source_bill_id integer, work_state text);
        create table public.civic_genome_rosetta_generation_target (
          target_name text primary key, rule_set_version text, rule_manifest_hash text, promoted_at timestamptz);
        insert into public.civic_genome_rosetta_generation_target values
          ('current','fixture',repeat('a',64),to_timestamp(1000));
        insert into public.civic_genome_bill
          select ('00000000-0000-0000-0000-' || lpad(i::text,12,'0'))::uuid,
                 jsonb_build_object('source_bill_id',i::text)
          from generate_series(1,5) i;
        insert into public.docket_bill_detail_cache
          select i,now(),'{"texts":[{"doc_id":"1","url":"https://example.invalid"}]}'::jsonb
          from generate_series(1,5) i;
        create table public.fixture_spine_calls (source_bill_id integer);
        create table public.fixture_failures (source_bill_id integer primary key);
        insert into public.fixture_failures values (2);
        -- Stand-in for the existing registration door. Only checkpoint control
        -- flow is under test, not production registration or Rosetta.
        create function public.register_docket_legislative_version_spine(p_id integer,p_enqueue boolean)
        returns jsonb language plpgsql as $fixture$
        begin
          if not p_enqueue then raise exception 'expected enqueue'; end if;
          insert into public.fixture_spine_calls values (p_id);
          if exists (select 1 from public.fixture_failures where source_bill_id=p_id) then
            raise exception using errcode='P0001',message='fixture failure after write';
          end if;
          insert into public.civic_genome_bill_version
            values (('00000000-0000-0000-0000-' || lpad(p_id::text,12,'0'))::uuid,p_id);
          insert into public.civic_genome_legislative_version_queue values (p_id);
          return jsonb_build_object('registered_document_count',1,'queued_or_refreshed_count',1);
        end $fixture$;
      `);
query(readFileSync("supabase/proposals/20261128_civic_genome_admission_checkpoint.proposal.sql","utf8"));
assert.deepEqual(state(),initial);

const worker = spawn("psql",args,{stdio:["pipe","pipe","pipe"]});
const lines = createInterface({input:worker.stdout});
let stderr = "";
worker.stderr.on("data",chunk => { stderr += chunk; });
const exited = new Promise((resolve,reject) => {
  worker.once("error",reject);
  worker.once("exit",code => code === 0 ? resolve() : reject(new Error("worker_exit_"+code+":"+stderr)));
});
let timer;
try {
  const locked = new Promise((resolve,reject) => {
    timer=setTimeout(()=>reject(new Error("worker_lock_marker_timeout:"+stderr)),10000);
    lines.on("line",line => { if(line==="LOCKED") resolve(); });
    worker.once("exit",()=>reject(new Error("worker_exited_before_lock:"+stderr)));
  });
  worker.stdin.write("begin;\n"+call+";\nselect 'LOCKED';\n");
  await locked;
  clearTimeout(timer);
  // A holds the checkpoint and has uncommitted registration/failure writes.
  // B must not advance or observe those writes.
  assert.deepEqual(receipt(),{status:"checkpoint_unavailable"});
  assert.deepEqual(state(),initial);
  // A disconnects without COMMIT; PostgreSQL must roll the entire window back.
  worker.stdin.end("\\q\n");
  await exited;
  assert.deepEqual(state(),initial);
  const first = receipt();
  assert.equal(first.registered_bills,1);
  assert.equal(first.failed,1);
  assert.equal(first.next_cursor,"00000000-0000-0000-0000-000000000002");
  const committed = state();
  assert.equal(committed.revision,1);
  assert.equal(committed.calls,1);
  assert.equal(committed.failures,1);
  // Cancel a later registration after its INSERT starts. The transaction must
  // not commit cursor, partial writes, or a misleading failure receipt.
  query(`
    create function public.fixture_delay() returns trigger language plpgsql as $delay$
    begin perform pg_sleep(2); return new; end $delay$;
    create trigger fixture_delay before insert on public.fixture_spine_calls
    for each row execute function public.fixture_delay();
  `);
  assert.throws(()=>query("set statement_timeout='250ms'; "+call), /statement timeout/);
  assert.deepEqual(state(),committed);
  query("drop trigger fixture_delay on public.fixture_spine_calls");
  const resumed = receipt();
  assert.equal(resumed.registered_bills,2);
  assert.equal(resumed.next_cursor,"00000000-0000-0000-0000-000000000004");
  assert.equal(state().revision,2);
  console.log(JSON.stringify({acceptance:"passed",independent_sessions:true,lock_exclusion:true,disconnect_rollback:true,statement_timeout_rollback:true,resume:true,actual_registration_spine:false}));
} finally {
  clearTimeout(timer);
  lines.close();
  if(worker.exitCode===null) worker.kill();
}
