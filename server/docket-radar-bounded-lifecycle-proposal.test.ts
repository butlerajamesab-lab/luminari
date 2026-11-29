import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const original = readFileSync("supabase/verification/docket_radar_original_20261129.sql","utf8").trim().replace(/;$/, "");
const candidate = readFileSync("supabase/proposals/20261129_docket_radar_bounded_lifecycle.proposal.sql","utf8").trim().replace(/;$/, "");
const route = readFileSync("server/routes/docket.ts","utf8");
const runtime = route.match(/`(with requested\(source_bill_id\)[\s\S]*?)`,\s*\[batch\]/)![1];
let db: PGlite;
beforeAll(async () => {
 db = new PGlite();
 // Exact live view definitions, minimal synthetic tables with captured column types.
 await db.exec(readFileSync("supabase/verification/docket_radar_live_view_fixture_schema_20261129.sql","utf8"));
 await db.exec(`
 insert into public.civic_genome_lifecycle_event_v2
 (genome_bill_id,state_code,source_bill_id,source_event_key,event_type,observed_at,importance)
 values
 ('00000000-0000-0000-0000-000000000001','WA',1,'old','amended',now()-interval '1 day',4),
 ('00000000-0000-0000-0000-000000000001','WA',1,'current','amended',now()-interval '2 days',2),
 ('00000000-0000-0000-0000-000000000001','WA',1,'tomb','source_tombstone',now(),20),
 ('00000000-0000-0000-0000-000000000001','WA',1,'aged','introduced',now()-interval '20 days',5),
 ('00000000-0000-0000-0000-000000000002','WA',2,'no-revision','amended',now(),5),
 ('00000000-0000-0000-0000-000000000003','CO',99,'outside','amended',now(),100),
 ('00000000-0000-0000-0000-000000000004','WA',4,'cross','amended',now(),5);
 insert into public.civic_genome_lifecycle_source_revision_v3
 (source_revision_id,genome_bill_id,source_bill_id,observed_at,created_at,source_event_keys)
 values
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001',1,now()-interval '3 days',now()-interval '3 days',array['old']),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001',1,now(),now(),array['current','tomb','aged','current']),
 ('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000003',99,now(),now(),array['outside']),
 ('00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000004',4,now()-interval '1 day',now()-interval '1 day',array['cross']),
 ('00000000-0000-0000-0000-000000000015','00000000-0000-0000-0000-000000000004',44,now(),now(),array[]::text[]);
 insert into public.docket_calendar_event_observation(bill_id,event_hash,event_date,event_class,description,source_detail_fetched_at)
 values (1,'floor',current_date+1,'floor_action','fixture',now()),
 (99,'outside-floor',current_date+1,'floor_action','outside',now());
 `);
},30000);
afterAll(async()=>{await db?.close()});
describe("Docket bounded canonical lifecycle radar",()=>{
 it("executes exactly the independently tested proposal in the route",()=>{expect(runtime).toEqual(candidate)});
 it("compares all output fields, preserves latest revision, duplicate event keys, tombstones and quarantine",async()=>{
  const ids=[1,2,3,4,1];
  const r=await db.query<{old_only:number,new_only:number,original_rows:number,candidate_rows:number}>(`
  with original as materialized (${original}), candidate as materialized (${candidate}),
  old_only as (select * from original except all select * from candidate),
  new_only as (select * from candidate except all select * from original)
  select (select count(*)::int from old_only) old_only,(select count(*)::int from new_only) new_only,
  (select count(*)::int from original) original_rows,(select count(*)::int from candidate) candidate_rows
  `,[ids]);
  expect(r.rows[0]).toEqual({old_only:0,new_only:0,original_rows:5,candidate_rows:5});
  const rows=(await db.query<Record<string,any>>(candidate,[ids])).rows;
  const first=rows.find(x=>x.source_bill_id===1)!;
  expect(Number(first.events_14d)).toEqual(2);
  expect(Number(first.amended_7d)).toEqual(2);
  expect(first.next_event_description).toEqual("fixture");
  expect(rows.find(x=>x.source_bill_id===4)?.velocity_score).toBeNull();
  expect(rows.find(x=>x.source_bill_id===2)?.velocity_score).toBeNull();
  expect(rows.some(x=>x.source_bill_id===99)).toBe(false);
  for(const row of rows)expect(row).toMatchObject({trait_class:null,base_count:null,latest_count:null,delta:null,base_has_trait_coverage:false,latest_has_trait_coverage:false});
 });
 it("does not produce rows for an empty request",async()=>{expect((await db.query(candidate,[[]])).rows).toEqual([])});
});
