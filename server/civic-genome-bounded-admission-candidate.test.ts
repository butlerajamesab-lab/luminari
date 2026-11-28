import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { SELECT_BOUNDED_ADMISSION_WINDOW_SQL } from "./civic-genome-bounded-admission-candidate";

const uuid = (n: number) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");

type window_result = {
  window_count: number;
  candidate_count: number;
  candidates: { genome_bill_id: string; source_bill_id: number }[];
  next_cursor: string | null;
  sweep_complete: boolean;
};

describe("bounded admission candidate (isolated PostgreSQL)", () => {
  it("does not skip overflow, preserves exclusion predicates, and wraps only at sweep end", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        create table public.civic_genome_bill (
          genome_bill_id uuid primary key, structural_dna_json jsonb not null);
        create table public.docket_bill_detail_cache (
          bill_id integer primary key, fetched_at timestamptz, bill jsonb);
        create table public.civic_genome_bill_version (
          genome_bill_id uuid, bill_version_id integer primary key);
        create table public.civic_genome_legislative_version_queue (bill_version_id integer primary key);
        create table public.docket_bill_detail_derived_work_v1 (source_bill_id integer, work_state text);
        insert into public.civic_genome_bill
          select ('00000000-0000-0000-0000-' || lpad(i::text,12,'0'))::uuid,
                 jsonb_build_object('source_bill_id',i::text)
          from generate_series(0,8) i;
        insert into public.docket_bill_detail_cache
          select i, now(),
          case when i=6 then '{}'::jsonb
            when i=8 then '{"amendments":[{"amendment_id":"80","url":"https://example.invalid"}]}'::jsonb
            else '{"texts":[{"doc_id":"1","url":"https://example.invalid"}]}'::jsonb end
          from generate_series(0,8) i;
        insert into public.civic_genome_bill_version values ('${uuid(2)}', 2);
        insert into public.civic_genome_legislative_version_queue values (2);
        insert into public.docket_bill_detail_derived_work_v1 values (5,'eligible');
      `);
      const read = async (cursor: string | null, scan = 4, cap = 2) => {
        const result = await db.query<window_result>(SELECT_BOUNDED_ADMISSION_WINDOW_SQL, [cap, cursor, scan]);
        expect(result.rows).toHaveLength(1);
        const row = result.rows[0]!;
        expect(row.window_count).toBeLessThanOrEqual(scan);
        expect(row.candidate_count).toBeLessThanOrEqual(cap);
        expect(row.candidate_count).toBe(row.candidates.length);
        return row;
      };
      const first = await read(null);
      expect(first.candidates.map(c => c.source_bill_id)).toEqual([0,1]);
      expect(first.next_cursor).toBe(uuid(1)); // 3 was eligible but not returned.
      expect(first.sweep_complete).toBe(false);
      const second = await read(first.next_cursor);
      expect(second.candidates.map(c => c.source_bill_id)).toEqual([3,4]);
      expect(second.next_cursor).toBe(uuid(4));
      const empty = await read(second.next_cursor, 2);
      expect(empty.candidates).toEqual([]);
      expect(empty.next_cursor).toBe(uuid(6));
      expect(empty.sweep_complete).toBe(false);
      const tail = await read(empty.next_cursor, 4, 3);
      expect(tail.candidates.map(c => c.source_bill_id)).toEqual([7,8]);
      expect(tail.next_cursor).toBeNull();
      expect(tail.sweep_complete).toBe(true);
      const exhausted = await read(uuid(8));
      expect(exhausted.window_count).toBe(0);
      expect(exhausted.next_cursor).toBeNull();
      expect(exhausted.sweep_complete).toBe(true);
      // Replay a persisted cursor: identical candidates on unchanged input.
      expect(await read(first.next_cursor)).toEqual(second);
      // A fresh sweep must see a previously excluded bill after its state changes.
      await db.exec("delete from public.civic_genome_legislative_version_queue where bill_version_id=2");
      const resumed = await read(uuid(1));
      expect(resumed.candidates.map(c => c.source_bill_id)).toEqual([2,3]);
    } finally {
      await db.close();
    }
  }, 30_000);
});
