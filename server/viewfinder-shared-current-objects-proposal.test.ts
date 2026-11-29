import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const original = readFileSync("supabase/verification/viewfinder_live_definition_20261129.sql", "utf8").trim().replace(/;$/, "");
const candidate = readFileSync("supabase/proposals/20261129_viewfinder_shared_current_objects.proposal.sql", "utf8").trim().replace(/;$/, "");
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  // Synthetic fixture at the canonical current-object interface, not a replacement for its ranking rules.
  await db.exec(`
    create table state_directory_profile_promotion (
      jurisdiction_code text, logical_record_id text, run_id text, record_fingerprint text,
      source_row_index int, row_payload jsonb, updated_at timestamptz, row_class text
    );
    create table public.v_lighthouse_civic_object_current_v1 (
      deadline text, description text, eligibility_summary text, name text, object_class text,
      object_ref text, organization_name text, section_name text, source_candidate_hash text,
      source_created_at timestamptz, source_locator text, state_code text, typed_ready boolean
    );
    insert into state_directory_profile_promotion values
      ('WA','wa','run','profile-wa',1,'{"state":"Washington","population":"fixture","medicaid":"expanded","min__wage":"$20"}','2026-01-01','jurisdiction_snapshot'),
      ('WA','wa','run','label-wa',2,'{"a":"UI Maximum"}','2026-01-01','jurisdiction_snapshot'),
      ('WA','wa','run','value-wa',3,'{"a":"$500"}','2026-01-01','jurisdiction_snapshot'),
      ('CO','co','run','registry-co',1,'{"registry_metric":"portability score","value":"70%"}','2026-01-01','registry_metric');
    insert into public.v_lighthouse_civic_object_current_v1
      (object_ref,object_class,state_code,organization_name,section_name,name,description,eligibility_summary,deadline,source_created_at,source_candidate_hash,source_locator,typed_ready)
    values
      ('med','resource','CO','Colorado Department of Health Care Policy and Financing','card','Medicaid',null,'expanded coverage with no coverage gap',null,'2026-01-02','medhash','medsource',true),
      ('med-short','resource','CO','Colorado Department of Health Care Policy and Financing','card','Medicaid',null,'expanded',null,'2026-01-03','medshort','medshort',true),
      ('wage','resource','CO','Colorado Department of Labor and Employment','card','Wage','minimum wage $15',null,null,'2026-01-03','wagehash','wagesource',true),
      ('wage-old','resource','CO','Colorado Department of Labor and Employment','card','Wage','minimum wage $14',null,null,'2026-01-01','wageold','wageold',true),
      ('ui','program','CO',null,'pass3_program_card','UI',null,'$700, 26 weeks maximum',null,'2026-01-02','uihash','uisource',true),
      ('appeal','workflow','CO',null,'pass3_workflow_step','Appeal',null,null,'20 days','2026-01-02','appealhash','appealsource',true),
      ('tanf','program','CO',null,'pass3_program_card','TANF',null,'$500 for family of 3',null,'2026-01-02','tanfhash','tanfsource',true),
      ('sol','policy_alert','CO',null,'pass3_policy_alert','3-Year Wage SOL',null,null,null,'2026-01-02','solhash','solsource',true),
      ('civil','resource','CO','Colorado Civil Rights Division','card','Rights','employment 300 days',null,null,'2026-01-02','civilhash','civilsource',true),
      ('alert','policy_alert','WA',null,'pass3_policy_alert','Washington policy alert',null,null,null,'2026-01-02','alert-hash','alert-source',true),
      ('untyped','policy_alert','WA',null,'pass3_policy_alert','Excluded untyped alert',null,null,null,'2026-01-03','untyped','untyped',false),
      ('foreign','resource','WA','Colorado Department of Labor and Employment','card','Wage','minimum wage $999',null,null,'2026-01-04','foreign','foreign',true),
      ('outside','resource','CO','Unrelated office','card','Other','minimum wage $999',null,null,'2026-01-04','outside','outside',true);
  `);
}, 30000);
afterAll(async () => { await db?.close(); });

async function equivalent() {
  const r = await db.query<{original_rows: number, candidate_rows: number, missing: number, extra: number}>(`
    with original as materialized (${original}), candidate as materialized (${candidate}),
    missing as (select * from original except all select * from candidate),
    extra as (select * from candidate except all select * from original)
    select (select count(*)::int from original) original_rows,
           (select count(*)::int from candidate) candidate_rows,
           (select count(*)::int from missing) missing,
           (select count(*)::int from extra) extra
  `);
  expect(r.rows[0]).toEqual({original_rows:2,candidate_rows:2,missing:0,extra:0});
  return (await db.query<Record<string, any>>(candidate)).rows;
}

describe("Viewfinder shared canonical objects", () => {
  it("matches all columns and both directions, exercises all eight consumers and provenance", async () => {
    const rows = await equivalent();
    const co = rows.find(r => r.jurisdiction_code === "CO")!;
    expect(co).toMatchObject({
      medicaid_raw:"expanded coverage with no coverage gap", medicaid_expanded:true,
      minimum_wage_raw:"minimum wage $15", ui_maximum_raw:"$700, 26 weeks maximum",
      ui_duration_raw:"$700, 26 weeks maximum", ui_duration_sort_weeks:26,
      ui_appeal_deadline_raw:"20 days", tanf_raw:"$500 for family of 3",
      wage_sol_raw:"3-Year Wage SOL", civil_rights_sol_raw:"employment 300 days",
      data_state:"source_bound_fallback"
    });
    const wa = rows.find(r => r.jurisdiction_code === "WA")!;
    expect(wa.alerts).toEqual(["Washington policy alert"]);
    expect(wa.provenance.alert_sources).toEqual([{object_ref:"alert",source_locator:"alert-source",source_candidate_hash:"alert-hash"}]);
    expect(wa.ui_maximum_raw).toEqual("$500");
  });
  it("preserves nulls when a source is missing, without cross-jurisdiction fallback", async () => {
    await db.exec("begin");
    try {
      await db.exec("delete from public.v_lighthouse_civic_object_current_v1 where object_ref in ('med','med-short','civil')");
      const co = (await equivalent()).find(r => r.jurisdiction_code === "CO")!;
      expect(co.medicaid_raw).toBeNull();
      expect(co.medicaid_expanded).toBeNull();
      expect(co.civil_rights_sol_raw).toBeNull();
    } finally { await db.exec("rollback"); }
  });
  it("retains identical values under equal-order ties; distinct-output ties remain a deployment gate", async () => {
    await db.exec("begin");
    try {
      await db.exec("insert into public.v_lighthouse_civic_object_current_v1 select deadline,description,eligibility_summary,name,object_class,'wage-tie',organization_name,section_name,'tie-hash',source_created_at,'tie-source',state_code,typed_ready from public.v_lighthouse_civic_object_current_v1 where object_ref='wage'");
      await equivalent();
    } finally { await db.exec("rollback"); }
  });
});
