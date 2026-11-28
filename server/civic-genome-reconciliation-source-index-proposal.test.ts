import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const proposal = readFileSync(
  new URL("../supabase/proposals/20261128_civic_genome_reconciliation_source_pair.proposal.sql", import.meta.url), "utf8",
);
describe("reconciliation source pair index proposal", () => {
  it("preserves all exact-pair rows and supports an indexed lookup on a disposable substrate", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        create table public.civic_genome_bill_version (
          bill_version_id int primary key,
          genome_bill_id int not null,
          source_bill_id int not null,
          source_document_key text,
          document_family text not null
        );
        create unique index civic_genome_bill_version_source_unique
          on public.civic_genome_bill_version(genome_bill_id,source_document_key);
        insert into public.civic_genome_bill_version
          select i,i/4,i/4,'text:'||i::text,'text'
          from generate_series(1,40000) i;
        insert into public.civic_genome_bill_version values
          (40001,40001,123,'shared-key','text'),
          (40002,40002,123,'shared-key','text'),
          (40003,40003,124,'shared-key','text'),
          (40004,40004,123,'shared-key','amendment'),
          (40005,40005,123,null,'text');
        analyze public.civic_genome_bill_version;
      `);
      const lookup = "select bill_version_id from public.civic_genome_bill_version where source_bill_id=123 and source_document_key='shared-key' and document_family='text' order by bill_version_id";
      const before = await db.query(lookup);
      expect(before.rows).toEqual([{bill_version_id:40001},{bill_version_id:40002}]);
      const before_plan = await db.query("explain (analyze,buffers,format text) "+lookup);
      // Embedded PostgreSQL does not exercise the live concurrent build.
      // Only index access and conservation are under test here.
      expect(proposal).toMatch(/create index concurrently if not exists/i);
      await db.exec(proposal.replace(/create index concurrently/i,"create index"));
      await db.exec("analyze public.civic_genome_bill_version");
      const after = await db.query(lookup);
      expect(after.rows).toEqual(before.rows);
      const after_plan = await db.query("explain (analyze,buffers,format text) "+lookup);
      expect(JSON.stringify(after_plan.rows)).toContain("civic_genome_bill_version_source_pair_lookup_v1");
      const count = await db.query<{ n: number }>("select count(*)::int n from public.civic_genome_bill_version");
      expect(count.rows[0]!.n).toBe(40005);
      const index = await db.query<{ indisvalid: boolean; indisready: boolean; indisunique: boolean }>(`
        select indisvalid,indisready,indisunique from pg_index
        where indexrelid='public.civic_genome_bill_version_source_pair_lookup_v1'::regclass
      `);
      expect(index.rows[0]).toEqual({indisvalid:true,indisready:true,indisunique:false});
      console.log(JSON.stringify({fixture_only:true,before:before_plan.rows,after:after_plan.rows}));
    } finally {
      await db.close();
    }
  },30000);
});
