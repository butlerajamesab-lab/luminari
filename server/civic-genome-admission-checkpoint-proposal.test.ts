import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { SELECT_BOUNDED_ADMISSION_WINDOW_SQL } from "./civic-genome-bounded-admission-candidate";

const proposal = readFileSync(
  new URL("../supabase/proposals/20261128_civic_genome_admission_checkpoint.proposal.sql", import.meta.url),
  "utf8",
);
const uuid = (n: number) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");

describe("durable Genome admission checkpoint proposal", () => {
  it("uses the exact merged selector, with only parameter substitution", () => {
    expect(proposal).toContain(SELECT_BOUNDED_ADMISSION_WINDOW_SQL
      .replaceAll("$1","v_batch").replaceAll("$2","v_cursor").replaceAll("$3","v_scan"));
  });

  it("commits receipts and cursor together, replays after rollback, and retries failures next sweep", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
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
      await db.exec(proposal);
      const invoke = async (version = "fixture") => {
        const result = await db.query<{ receipt: Record<string, unknown> }>(
          "select public.civic_genome_admission_window_v1($1,$2,$3,2,3) receipt",
          [version,"a".repeat(64),1000000],
        );
        return result.rows[0]!.receipt;
      };
      const checkpoint = async () => (await db.query<{
        cursor_bill_id: string | null; revision: string | number; sweep_no: string | number;
      }>("select cursor_bill_id,revision,sweep_no from public.civic_genome_admission_checkpoint_v1")).rows[0]!;
      const count = async (table: string) => Number((await db.query<{ n: string | number }>(
        "select count(*) n from public." + table,
      )).rows[0]!.n);
      expect(await invoke("wrong")).toEqual({status:"target_mismatch"});
      expect(Number((await checkpoint()).revision)).toBe(0);
      expect(await count("fixture_spine_calls")).toBe(0);
      await db.exec("begin");
      const tentative = await invoke();
      expect(tentative).toMatchObject({status:"processed",registered_bills:1,failed:1,next_cursor:uuid(2)});
      await db.exec("rollback");
      expect(Number((await checkpoint()).revision)).toBe(0);
      expect(await count("fixture_spine_calls")).toBe(0);
      expect(await count("civic_genome_admission_failure_receipt_v1")).toBe(0);
      const first = await invoke();
      expect(first).toMatchObject({registered_bills:1,failed:1,next_cursor:uuid(2),sweep_complete:false});
      expect(await count("fixture_spine_calls")).toBe(1);
      expect(await count("civic_genome_admission_failure_receipt_v1")).toBe(1);
      expect((await checkpoint()).cursor_bill_id).toBe(uuid(2));
      const second = await invoke();
      expect(second).toMatchObject({registered_bills:2,next_cursor:uuid(4),sweep_complete:false});
      const third = await invoke();
      expect(third).toMatchObject({registered_bills:1,next_cursor:null,sweep_complete:true,idle_sweep:false,sweep_had_failure:true});
      expect(Number((await checkpoint()).sweep_no)).toBe(1);
      await db.exec("delete from public.fixture_failures where source_bill_id=2");
      const retry = await invoke();
      expect(retry).toMatchObject({registered_bills:1,failed:0,next_cursor:uuid(3)});
      expect(await count("fixture_spine_calls")).toBe(5);
      expect(await count("civic_genome_admission_failure_receipt_v1")).toBe(1);
      const complete = await invoke();
      expect(complete).toMatchObject({registered_bills:0,sweep_complete:true,idle_sweep:false});
      const empty = await invoke();
      expect(empty).toMatchObject({registered_bills:0,sweep_complete:false,idle_sweep:false});
      expect(await invoke()).toMatchObject({registered_bills:0,sweep_complete:true,idle_sweep:true});
      const acl = await db.query<{ anon: boolean; authenticated: boolean; service_role: boolean }>(`
        select has_function_privilege('anon','public.civic_genome_admission_window_v1(text,text,bigint,integer,integer)','execute') anon,
        has_function_privilege('authenticated','public.civic_genome_admission_window_v1(text,text,bigint,integer,integer)','execute') authenticated,
        has_function_privilege('service_role','public.civic_genome_admission_window_v1(text,text,bigint,integer,integer)','execute') service_role
      `);
      expect(acl.rows[0]).toEqual({anon:false,authenticated:false,service_role:false});
    } finally {
      await db.close();
    }
  }, 30_000);
});
