/**
 * Asks the real table definition, taken from the migrations, in a scratch
 * Postgres. The Washington entries are stored ones, read on 2026-12-24.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./db", () => ({ pool: { query: state.query } }));

import type { SupportGroup } from "@shared/support-help";
import { ALL_PLACES } from "@shared/jurisdiction-substrate";
import { arrange_help, find_support, HELD_BACK, HELP_KINDS, KINDS_BY_DOMAIN, kinds_for, PIPELINE_DOMAIN_MAP, state_spellings } from "./support-matcher";

const MIGRATION = "supabase/migrations/20260816063000_visibility_legacy_tables_foundation.sql";
const WASHINGTON = { code: "WA", name: "Washington" };
const database = new PGlite();

interface StoredEntry { source_table?: string; source_id?: string; name: string; category: string; state_code: string | null; phone?: string; website?: string; eligibility_notes?: string; is_active?: number }
const HOUSING_AUTHORITY = { name: "Seattle Housing Authority", category: "housing_provider", state_code: "WA", phone: "206-615-3300", website: "https://seattlehousing.org", eligibility_notes: "Income-qualified Seattle residents" };
const STORED: StoredEntry[] = [
  { name: "Tenants Union of Washington State", category: "tenant_advocacy_organization", state_code: "Washington", phone: "206-723-0500", website: "https://tenantsunion.org/" },
  { name: "Northwest Justice Project", category: "legal_aid_organization", state_code: "Washington", phone: "888-201-1014", website: "https://nwjustice.org/" },
  { name: "Northwest Justice Project", category: "legal_aid", state_code: "WA", phone: "888-201-1014", website: "https://nwjustice.org", eligibility_notes: "Low-income Washingtonians" },
  { name: "Housing Justice Project (legal aid)", category: "legal_aid", state_code: "wa-seattle", phone: "https://www.kcba.org/?pg=Housing-Justice-Project", website: "https://www.kcba.org/?pg=Housing-Justice-Project", eligibility_notes: "King County renters facing eviction" },
  HOUSING_AUTHORITY,
  { name: "Plymouth Housing", category: "housing_rent", state_code: "wa-seattle", phone: "https://plymouthhousing.org", website: "https://plymouthhousing.org", eligibility_notes: "Chronically homeless adults" },
  { name: "Basic Food (WA SNAP)", category: "food_nutrition", state_code: "wa-state", phone: "https://washingtonconnection.org", website: "https://washingtonconnection.org" },
  { name: "WIC - Washington State", category: "benefits_office", state_code: "WA", phone: "800-841-1410", website: "https://doh.wa.gov/wic" },
  { name: "Washington Office of Administrative Hearings", category: "benefits_appeals", state_code: "wa", phone: "https://oah.wa.gov/", website: "https://oah.wa.gov/" },
  { name: "Washington Department of Labor and Industries", category: "workplace_safety_and_retaliation_enforcement", state_code: "wa", website: "https://www.lni.wa.gov/workers-rights/workplace-complaints/worker-rights-complaints" },
  { name: "Washington Human Rights Commission", category: "civil_rights_enforcement", state_code: "wa", phone: "https://www.hum.wa.gov/", website: "https://www.hum.wa.gov/", eligibility_notes: "Employment discrimination, Housing discrimination, Public accommodations discrimination" },
  { name: "Equal Employment Opportunity Commission", category: "age_and_disability_discrimination", state_code: "federal", phone: "https://www.eeoc.gov/filing-charge-discrimination", website: "https://www.eeoc.gov/filing-charge-discrimination", eligibility_notes: "ADA violations, ADEA violations, Retaliation" },
  { name: "Oregon Bureau of Labor and Industries", category: "employment_and_housing_civil_rights", state_code: "or", website: "https://www.oregon.gov/boli/" },
  { name: "Idaho Human Rights Commission (IHRC)", category: "enforcement", state_code: "ID", phone: "https://humanrights.idaho.gov", website: "https://humanrights.idaho.gov", eligibility_notes: "Employment and housing discrimination under Idaho Human Rights Act. 1-year SOL." },
  { name: "Wage and Hour Division", category: "federal_labor_enforcement_agency", state_code: "federal", phone: "866-487-9243", website: "https://www.dol.gov/agencies/whd" },
  { name: "Southern Arizona Legal Aid (SALA)", category: "legal_aid", state_code: "AZ", phone: "520-623-9461 / 800-248-6789", website: "sazlegalaid.org" },
  { name: "Working Families Tax Credit", category: "benefits_office", state_code: "WA", phone: "", website: "https://workingfamiliescredit.wa.gov" },
  { name: "AARP", category: "senior_advocacy_organization", state_code: "national", phone: "888-687-2277", website: "https://www.aarp.org/" },
  { name: "LawHelp.org", category: "legal_resource_directory", state_code: "national", phone: "unresolved_public_phone", website: "https://www.lawhelp.org/" },
  { name: "Washington State Human Rights Commission", category: "housing_and_public_accommodations", state_code: "wa", website: "https://www.hum.wa.gov/" },
  { name: "Washington State Office of the Attorney General Consumer Protection Division", category: "housing_and_consumer_protection", state_code: "wa", website: "https://www.atg.wa.gov/file-complaint" },
  { name: "Washington Insurance Consumer Complaint System", category: "state_insurance_appeals_system", state_code: "Washington", phone: "800-562-6900", website: "https://www.insurance.wa.gov/file-complaint-or-check-your-complaint-status" },
  { name: "Harborview Medical Center", category: "public_hospital_system", state_code: "Washington", phone: "206-744-3000", website: "https://www.uwmedicine.org/locations/harborview-medical-center" },
  { name: "Washington Employment Security Department", category: "state_employment_agency", state_code: "Washington", phone: "800-318-6022", website: "https://esd.wa.gov/" },
  { name: "Administration for Children and Families Office of Child Care", category: "childcare_subsidy_and_provider_compliance", state_code: "federal", website: "https://www.acf.hhs.gov/occ" },
  { name: "Childhelp National Child Abuse Hotline", category: "child_abuse_hotline", state_code: "national", phone: "800-422-4453", website: "https://www.childhelphotline.org/" },
  { name: "Consumer Financial Protection Bureau", category: "consumer_financial_protection", state_code: "federal", website: "https://www.consumerfinance.gov/complaint/" },
  { name: "Nevada Legal Services", category: "legal_aid", state_code: "NV", phone: "775-284-3491", website: "https://nlslaw.net" },
  { name: "Office at health.state.md.us", category: "legal_aid", state_code: "MD", phone: "410-555-0100" },
  { name: "Disability Rights Washington", category: "disability_rights_organization", state_code: "Washington", phone: "800-562-2702", website: "https://www.disabilityrightswa.org/" },
  { name: "Puget Sound Energy Assistance Programs", category: "regional_utility_assistance_program", state_code: "Washington", phone: "888-225-5773", website: "https://www.pse.com/" },
  { name: "Washington State Coalition Against Domestic Violence", category: "state_domestic_violence_coalition", state_code: "Washington", phone: "360-586-1022", website: "https://wscadv.org/" },
  { name: "National Domestic Violence Hotline", category: "national_domestic_violence_hotline", state_code: "national", phone: "800-799-7233", website: "https://www.thehotline.org/" },
  { name: "Hawaii Civil Rights Commission", category: "housing", state_code: "hi", phone: "https://labor.hawaii.gov/hcrc/", website: "https://labor.hawaii.gov/hcrc/" },
  { name: "VT Attorney General — Civil Rights Unit (Private Employment Discrimination)    ★", category: "resource", state_code: "VERMONT", phone: "802-828-3171 (general) │ 888-745-9195 (VT toll-free)", website: "https://ago.vermont.gov/divisions/civil-rights" },
  { name: "VT Human Rights Commission (VHRC) — Housing, Public Accommodations, State Employment    ★", category: "resource", state_code: "VERMONT", website: "https://hrc.vermont.gov/" },
  { name: "National Disability Rights Network (NDRN)", category: "federal_agency", state_code: "US", phone: "202-408-9514; TTY 202-408-9521; Fax 202-408-9520", website: "https://www.ndrn.org" },
  { name: "ADA National Network", category: "disability_rights_resource_network", state_code: "national", phone: "800-949-4232", website: "https://adata.org/" },
  { name: "Autistic Self Advocacy Network", category: "disability_advocacy_organization", state_code: "national", phone: "202-596-1056", website: "https://autisticadvocacy.org/" },
  { name: "Bazelon Center for Mental Health Law", category: "mental_disability_rights_organization", state_code: "national", phone: "202-467-5730", website: "https://www.bazelon.org/" },
  { name: "Low Income Home Energy Assistance Program", category: "utility_assistance_program", state_code: "federal_state", phone: "866-674-6327", website: "https://www.acf.hhs.gov/ocs/programs/liheap" },
  { name: "Disability Law Center of Alaska", category: "resource", state_code: "ALASKA", phone: "Toll-free statewide: 800-478-1234 | Anchorage: 907-565-1002", website: "https://www.dlcak.org" },
  { name: "AZ Center for Disability Law (azdisabilitylaw.org / 602-274-6287)", category: "general_resource", state_code: "AZ", phone: "602-274-6287", website: "azdisabilitylaw.org" },
  { name: "Disability Rights Connecticut (DRCT) — P&A Organization    ★", category: "resource", state_code: "CONNECTICUT", phone: "860-297-4300 │ Toll-free 800-842-7303", website: "https://drct.org/" },
  { name: "Disability Rights Florida (DRF)", category: "Nonprofit/P&A", state_code: "FL", phone: "800-342-0823 / disabilityrightsflorida.org" },
  { name: "Disability Law Center (DLC) — MA P&A Organization    ★", category: "resource", state_code: "MASSACHUSETTS", phone: "https://www.dlc-ma.org/", website: "https://www.dlc-ma.org/" },
  { name: "Disabilities Rights Center of NH (DRC-NH) — P&A Organization    ★", category: "resource", state_code: "NEW HAMPSHIRE", phone: "603-228-0432 │ Toll-free 800-834-1721", website: "https://drcnh.org/" },
  { name: "Disability Rights New Jersey (DRNJ) — P&A Organization    ★", category: "resource", state_code: "NEW JERSEY", phone: "800-922-7233 │ TTY 609-633-7106", website: "https://www.drnj.org/" },
  { name: "RI Disability Law Center (RIDLC) — P&A Organization    ★", category: "resource", state_code: "RHODE ISLAND", phone: "401-831-3150 │ TTY 401-831-5335", website: "https://www.ridlc.org/" },
  { name: "Disability Law Center (DLC) — Utah", category: "resource", state_code: "UTAH", phone: "801-363-1347 | Toll-free 800-662-9080", website: "https://www.disabilitylawcenter.org" },
  { name: "Disability Rights Vermont (DRVT) — P&A Organization    ★", category: "resource", state_code: "VERMONT", phone: "800-834-7890 (VT toll-free) | 802-229-1355", website: "https://www.disabilityrightsvt.org/" },
  { name: "Disability Rights Advocates (DRA) — NYC    ★", category: "resource", state_code: "NEW YORK", phone: "212-644-8644", website: "https://dralegal.org/" },
  // These must never show.
  { source_table: "registry_programs", source_id: "lmn_df4e1161f86c8af90348b662", name: "Disabilities Law Program — Community Legal Aid Society (CLASI)", category: "resource", state_code: "DELAWARE", phone: "302-575-0660 | Toll-free 800-222-9590", website: "https://www.clasi.org/disabilities-law-program/" },
  { source_table: "normalized_civic_resource", source_id: "e613927e-c957-4c9b-b214-f90a560fc697", name: "Wisconsin WHEAP (Home Energy Assistance Program)", category: "service", state_code: "WI", phone: "608-266-7601" },
  { source_table: "normalized_civic_resource", source_id: "c72f7801-c90d-432e-90f7-26bde493ff2b", name: "Wisconsin WHEAP (Home Energy Assistance Program)", category: "community_resource", state_code: "WI", phone: "608-266-7601" },
  { source_table: "registry_programs", source_id: "lmn_ab33101e719386496165e612", name: "Proyecto DILOU -- Disability Rights Puerto Rico    ★", category: "resource", state_code: "PUERTO RICO", phone: "787-727-2977 | 800-981-7777 (toll-free)" },
  { source_table: "registry_programs", source_id: "lmn_dcf459fc8ac4630560370e1b", name: "VI Disability Rights Center (VIDRC) -- P&A Organization    ★", category: "resource", state_code: "US VIRGIN ISLANDS", phone: "340-774-0953 (VI DD Council -- for referral) (verify)" },
  { source_table: "normalized_civic_resource", source_id: "e805570c-db98-4700-9bfb-c63eeb87fb87", name: "Alabama LIHEAP (DHR)", category: "service", state_code: "AL", phone: "334-242-1773" },
  { source_table: "normalized_civic_resource", source_id: "338835be-5b03-4a56-a3a6-538bd100ec02", name: "Alabama LIHEAP (DHR)", category: "community_resource", state_code: "AL", phone: "334-242-1773" },
  { source_table: "registry_programs", source_id: "v313_f04cb43c9fce33337c4179e0", name: "Colorado LEAP (Energy Assistance)", category: "service", state_code: "CO", phone: "cdhs.colorado.gov/leap · 866-432-8435" },
  { source_table: "registry_programs", source_id: "v313_25ec0dee8f621c61f362dac7", name: "LIHEAP / Energy Assistance", category: "service", state_code: "CT", phone: "ct.gov/dss/energy · 855-626-6632" },
  { source_table: "normalized_civic_resource", source_id: "fd2f3de4-0b28-4e19-9980-f17ae9b59a0b", name: "Kentucky LIHEAP / Low-Income Energy Assistance", category: "service", state_code: "KY", phone: "800-456-3452" },
  { source_table: "normalized_civic_resource", source_id: "55a0034e-9d8b-4212-91a7-dc383421472d", name: "Kentucky LIHEAP / Low-Income Energy Assistance", category: "community_resource", state_code: "KY", phone: "800-456-3452" },
  { source_table: "normalized_civic_resource", source_id: "63484e89-7a84-4c44-87d1-f90ddac8ab23", name: "Michigan LIHEAP / MEAP (Energy Assistance)", category: "service", state_code: "MI", phone: "800-642-3195" },
  { source_table: "normalized_civic_resource", source_id: "814906f4-1a0c-4c9a-8ed5-11e11ef189dc", name: "Michigan LIHEAP / MEAP (Energy Assistance)", category: "community_resource", state_code: "MI", phone: "800-642-3195" },
  { source_table: "normalized_civic_resource", source_id: "448f173a-8c5a-4ddc-97c7-084bf7a2d2f8", name: "Minnesota LIHEAP / Energy Assistance Program (EAP)", category: "service", state_code: "MN", phone: "800-657-3710" },
  { source_table: "normalized_civic_resource", source_id: "4818480c-36f0-448f-a759-f0948c053215", name: "Minnesota LIHEAP / Energy Assistance Program (EAP)", category: "community_resource", state_code: "MN", phone: "800-657-3710" },
  { source_table: "normalized_civic_resource", source_id: "8fe72484-ab43-4225-b920-fa4d29d81df7", name: "NC LIEAP / Energy Assistance (DHHS)", category: "service", state_code: "NC", phone: "919-527-6513" },
  { source_table: "normalized_civic_resource", source_id: "efc9b875-4a55-42f1-a37a-ac21240a5317", name: "NC LIEAP / Energy Assistance (DHHS)", category: "community_resource", state_code: "NC", phone: "919-527-6513" },
  { source_table: "normalized_civic_resource", source_id: "a79e291b-7df4-44f2-9a7b-60d1838e50ad", name: "SC LIEAP / Energy Assistance (DSS)", category: "service", state_code: "SC", phone: "800-311-7220" },
  { source_table: "normalized_civic_resource", source_id: "6435e246-3459-4dcb-82a3-a9d89a04a9a8", name: "SC LIEAP / Energy Assistance (DSS)", category: "community_resource", state_code: "SC", phone: "800-311-7220" },
  { source_table: "normalized_civic_resource", source_id: "91a3e83a-d149-42c4-b183-c6468ded21ca", name: "Virginia LIHEAP / Fuel Assistance (DSS)", category: "service", state_code: "VA", phone: "804-726-7000" },
  { source_table: "normalized_civic_resource", source_id: "ddb8512c-cf25-4377-8106-e83914066384", name: "Virginia LIHEAP / Fuel Assistance (DSS)", category: "community_resource", state_code: "VA", phone: "804-726-7000" },
  { source_table: "registry_programs", source_id: "lmn_582942820df056b10d23115b", name: "Tennessee Human Rights Commission", category: "employment_and_housing_discrimination", state_code: "tn", website: "https://www.tn.gov/humanrights.html" },
  { source_table: "registry_programs", source_id: "lmn_f6379b55f429c1541d779728", name: "Puerto Rico Anti-Discrimination Unit (UAD) -- FEPA Civil Rights Gateway    ★", category: "resource", state_code: "PUERTO RICO", phone: "787-754-5806 | Not published -- use website" },
  { source_table: "legal_enforcement_records", source_id: "345", name: "Hawaii Civil Rights Commission", category: "enforcement", state_code: "Hawaii (HI)", website: "https://labor.hawaii.gov/" },
  { source_table: "legal_aid_organizations", source_id: "30011", name: "Community Legal Aid Society", category: "Legal Aid", state_code: "DE", phone: "302-575-0408", website: "https://clasi.org" },
  { source_table: "normalized_civic_resource", source_id: "58275d45-ef3d-4a2a-9eb5-7517dfa62dd7", name: "Community Legal Aid Society Delaware", category: "legal_aid", state_code: "DE", phone: "302-575-0408", website: "https://clasi.org" },
  { source_table: "normalized_civic_resource", source_id: "b502c139-92f7-4d23-aae4-f1de1b013b7f", name: "Community Legal Aid Society Delaware", category: "legal_aid", state_code: "DE", phone: "302-575-0408", website: "https://clasi.org" },
  { source_table: "registry_programs", source_id: "lmn_2a01658fed7fead035684aac", name: "Community Legal Aid Society (Delaware)", category: "legal_aid", state_code: "delaware", phone: "https://cladsociety.org", website: "https://cladsociety.org" },
  ...["DE", "NV"].flatMap(state_code => [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(table => ({ name: `luminari-registry.docx table ${table}`, category: "legal_aid", state_code, phone: `302-555-01${table}` }))),
  { source_table: "normalized_civic_resource", source_id: "cc1e93c8-ec71-4a11-a342-6cfc95db24b6", name: "Housing Justice Project Eviction Defense", category: "legal_aid", state_code: "WA", phone: "206-267-7090", website: "https://tenantlawcenter.org" },
  { source_table: "normalized_civic_resource", source_id: "d8aa7b5a-1928-4f3a-9073-e403734b71b3", name: "Housing Justice Project - Eviction Defense", category: "legal_aid", state_code: "WA", phone: "206-267-7090", website: "https://tenantlawcenter.org" },
  { source_table: "registry_programs", source_id: "lmn_92cfd5ca4deca2e22decf2c4", name: "Section 184 Indian Home Loan (WA)", category: "housing_rent", state_code: "wa-state", phone: "https://kcha.org", website: "https://kcha.org" },
  { source_table: "registry_programs", source_id: "lmn_cdee12933cf663a582ccabf6", name: "Working Families Tax Credit", category: "food_nutrition", state_code: "wa-state", website: "https://workingfamiliescredit.wa.gov" },
  { name: "Wage office with a file name", category: "wage_enforcement", state_code: "Federal", website: "luminari-federal-master-4.docx |" },
  { name: "Wage office with a sentence", category: "wage_enforcement", state_code: "WA", website: "dol.gov/whd SOL: 2 years (3 if willful)" },
  { name: "LADWP EZ-SAVE Program", category: "general_resource", state_code: null },
  { name: "King County Bar Association – Lawyer Referral", category: "legal_aid", state_code: "WA" },
  { name: "NHTSA", category: "enforcement", state_code: "Federal", website: "https://www.nhtsa.gov/vehicle-safety" },
  { ...HOUSING_AUTHORITY, name: "An inactive entry", is_active: 0 },
  { ...HOUSING_AUTHORITY, name: "An entry with no state", state_code: null },
  { ...HOUSING_AUTHORITY, name: "Another state's entry", state_code: "OR" },
];
const OFFICES = ["Aberdeen", "Auburn", "Belltown", "Everett", "Kelso", "Yakima"].map(town => (
  { name: `${town} Community Services Office`, category: "benefits_office", state_code: "WA", website: "https://www.dshs.wa.gov/office-locations" }));

const names = (groups: SupportGroup[]) => groups.map(group => [group.label, ...group.entries.map(entry => entry.name)]);

let next_id = 1;
async function store(entry: StoredEntry) {
  const row = { id: next_id++, source_table: "test", source_id: String(next_id).padStart(4, "0"), resource_type: entry.category, domain: "civic", verification_status: "canonical", is_active: 1, ...entry };
  const columns = Object.keys(row);
  await database.query(`insert into stored_entries (${columns.join(", ")}) values (${columns.map((_, index) => `$${index + 1}`).join(", ")})`, Object.values(row));
}

beforeAll(async () => {
  const sql = readFileSync(resolve(process.cwd(), MIGRATION), "utf8");
  const definition = /create table[^;]*?unified_resources[^;]*;/i.exec(sql)![0];
  await database.exec(definition);
  // The live site reads a view whose id is each row's position, so it moves when a row is added.
  const { rows } = await database.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'unified_resources' and column_name <> 'id' order by ordinal_position");
  await database.exec(`alter table unified_resources rename to stored_entries;
    create view unified_resources as
      select row_number() over (order by source_table, source_id)::int as id, ${rows.map(row => row.column_name).join(", ")} from stored_entries;`);
  for (const entry of [...STORED, ...OFFICES]) await store(entry);
  // Newer rows of other kinds. The old lookup read only the newest 20.
  for (let extra = 0; extra < 40; extra += 1) await store({ name: `Newer entry ${extra}`, category: "community_resource", state_code: "WA", phone: "206-555-0100" });
}, 60_000);
afterAll(() => database.close());
beforeEach(() => state.query.mockImplementation((text: string, values: unknown[]) => database.query(text, values)));

describe("help chosen by state and kind", () => {
  it("answers for housing in Washington, though 40 newer rows are stored", async () => {
    const help = await find_support("tenant_rights", WASHINGTON);
    expect(names(help.state_help)).toEqual([
      ["Renters' rights and housing complaints", "Tenants Union of Washington State", "Washington State Human Rights Commission", "Washington State Office of the Attorney General Consumer Protection Division"],
      ["Free legal help", "Northwest Justice Project", "Housing Justice Project (legal aid)"],
      ["Housing and help with rent", "Seattle Housing Authority", "Plymouth Housing"],
    ]);
    expect(names(help.federal_help)).toEqual([["Free legal help", "LawHelp.org"]]);
    expect(help.nothing_for).toEqual([]);
    expect(help.find_help_path).toBe("/find-help?problem=housing_violation&state=WA");
  });

  it("answers for food, with food first", async () => {
    const help = await find_support("snap_denial", WASHINGTON);
    expect(names(help.state_help)).toEqual([
      ["Benefits appeals", "Washington Office of Administrative Hearings"],
      ["Food", "Basic Food (WA SNAP)"],
      ["Benefits programs and offices", "WIC - Washington State", "Working Families Tax Credit"],
      ["Free legal help", "Northwest Justice Project"],
    ]);
  });

  it("answers for wages, and keeps nationwide offices apart", async () => {
    const help = await find_support("wage_theft", WASHINGTON);
    expect(names(help.state_help)[0]).toEqual(["Workers' rights complaints", "Washington Department of Labor and Industries"]);
    expect(names(help.federal_help)[0]).toEqual(["Workers' rights complaints", "Wage and Hour Division"]);
    expect(help.nothing_for).toEqual([]);
  });

  it("says what is missing for elder care", async () => {
    const help = await find_support("elder_abuse", WASHINGTON);
    expect(help.nothing_for).toEqual(["Help for older adults"]);
    expect(names(help.federal_help)[0]).toEqual(["Help for older adults", "AARP"]);
    expect(help.find_help_path).toBe("/find-help?problem=elder_abuse&state=WA");
  });

  it("shows only nationwide help when the case has no state", async () => {
    const help = await find_support("tenant_rights", null);
    expect(help.state_help).toEqual([]);
    expect(names(help.federal_help)).toEqual([["Free legal help", "LawHelp.org"]]);
  });

  it("doesn't guess for a topic it holds no kinds for", async () => {
    for (const topic of ["other", null, "constructor"]) {
      expect(await find_support(topic, WASHINGTON)).toMatchObject({ topic_known: false, state_help: [], federal_help: [] });
    }
  });

  it("gives a phone only when it can be dialed, and names the place a local entry serves", async () => {
    const { state_help } = await find_support("tenant_rights", WASHINGTON);
    const plymouth = state_help.flatMap(group => group.entries).find(entry => entry.name === "Plymouth Housing");
    expect(plymouth).toMatchObject({ phone: null, website: "https://plymouthhousing.org", place: "Seattle" });
  });

  it("holds back the entries named as wrong, and still gives renters legal help and Find Help", async () => {
    for (const topic of Object.keys(PIPELINE_DOMAIN_MAP)) {
      const { start_with, state_help, federal_help } = await find_support(topic, WASHINGTON);
      const shown = [...start_with, ...state_help, ...federal_help].flatMap(group => group.entries);
      expect(JSON.stringify(shown), topic).not.toMatch(/267-7090|tenantlawcenter|kcha\.org/);
    }
    for (const topic of Object.keys(PIPELINE_DOMAIN_MAP).filter(topic => kinds_for(topic)!.includes("housing_rights"))) {
      const help = await find_support(topic, WASHINGTON);
      expect(help.state_help.find(group => group.label === "Free legal help")?.entries[0], topic).toMatchObject({ name: "Northwest Justice Project", phone: "888-201-1014" });
      expect(help.find_help_path, topic).toMatch(/^\/find-help\?problem=\w+&state=WA$/);
    }
  });

  it("still holds them back, and nothing else, after a row is added ahead of them", async () => {
    const all_shown = async () => {
      const shown = new Set<string>();
      for (const topic of Object.keys(PIPELINE_DOMAIN_MAP)) {
        const { start_with, state_help, federal_help } = await find_support(topic, WASHINGTON);
        for (const { entries } of [...start_with, ...state_help, ...federal_help]) for (const { name, website } of entries) shown.add(`${name} ${website}`);
      }
      return [...shown].sort();
    };
    const positions = async () => (await database.query<{ id: number }>(
      "select id from unified_resources where source_table = any($1) order by id", [HELD_BACK.map(row => row.source_table)])).rows.map(row => row.id);
    const [shown_before, positions_before] = [await all_shown(), await positions()];
    await store({ source_table: "a_table_that_sorts_first", name: "A new entry", category: "community_resource", state_code: "WA", phone: "206-555-0100" });
    expect(await positions()).toEqual(positions_before.map(position => position + 1));
    expect(await all_shown()).toEqual(shown_before);
    expect(positions_before).toHaveLength(HELD_BACK.flatMap(row => row.source_ids).length);
  });

  it("keeps the eviction office in view when general legal offices fill the list", () => {
    const stored = [
      ["Columbia Legal Services", "Washington"], ["Coordinated Legal Education Advice and Referral", "Washington"], ["Northwest Justice Project", "WA"],
      ["CLEAR*Online / Washington Law Help", "WA"], ["Native American Rights Fund (NARF)", "WA"], ["Northwest Immigrant Rights Project (NWIRP)", "WA"],
      ["Self-Help Washington (Courts)", "WA"], ["WSBA Modest Means Program", "WA"], ["Benefits Law Center", "wa-king-county"],
      ["Eastside Legal Assistance Program (ELAP)", "wa-king-county"], ["Housing Justice Project (Eviction Defense)", "wa-king-county"],
    ].map(([name, state_code], index) => ({
      id: index + 1, name, state_code, category: "legal_aid", description: null, phone: null, website: `https://example.org/${index}`, email: null, eligibility_notes: null, apply_notes: null,
    }));
    const [legal] = arrange_help(["housing_rights", "legal"], stored).state_help;
    expect(legal.entries).toHaveLength(10);
    expect(legal.entries.slice(-2).map(entry => entry.name)).toEqual(["Housing Justice Project (Eviction Defense)", "Benefits Law Center"]);
    const unemployment = { ...stored[0], id: 99, name: "Unemployment Law Project", website: "https://unemploymentlawproject.org" };
    const for_wages = arrange_help(["work_rights", "legal", "jobs"], [unemployment, ...stored]).state_help[0].entries.map(entry => entry.name);
    expect(for_wages[0]).toBe("CLEAR*Online / Washington Law Help");
    expect(for_wages).toContain("Unemployment Law Project");
    expect(for_wages).not.toContain("Housing Justice Project (Eviction Defense)");
  });

  it("keeps the eviction office when ten statewide legal offices would fill the list", () => {
    const row = (id: number, name: string, state_code: string, category = "legal_aid") => ({
      id, name, state_code, category, description: null, phone: null, website: `https://example.org/${id}`, email: null, eligibility_notes: null, apply_notes: null });
    const statewide = Array.from({ length: 12 }, (_, index) => row(index + 1, `Statewide legal office ${String.fromCharCode(65 + index)}`, "WA"));
    const [legal] = arrange_help(["housing_rights", "legal"], [...statewide, row(50, "Housing Justice Project (Eviction Defense)", "wa-king-county")]).state_help;
    expect(legal.entries.map(entry => entry.name)).toEqual([...statewide.slice(0, 9).map(entry => entry.name), "Housing Justice Project (Eviction Defense)"]);
  });

  it("shows the real office, not entries named after an import file", async () => {
    const legal_in = async (code: string, name: string) => names((await find_support("tenant_rights", { code, name })).state_help);
    expect(await legal_in("NV", "Nevada")).toEqual([["Free legal help", "Nevada Legal Services"]]);
    expect(await legal_in("MD", "Maryland")).toEqual([["Free legal help", "Office at health.state.md.us"]]);
  });

  it("says Delaware's legal aid is not confirmed, and shows neither of its stored numbers", async () => {
    for (const topic of ["tenant_rights", "domestic_violence"]) {
      const help = await find_support(topic, { code: "DE", name: "Delaware" });
      expect(help.state_help, topic).toEqual([]);
      expect(help.unconfirmed_for, topic).toEqual(["Free legal help"]);
      expect(help.nothing_for, topic).not.toContain("Free legal help");
      expect(names(help.federal_help), topic).toContainEqual(["Free legal help", "LawHelp.org"]);
      expect(help.find_help_path, topic).toMatch(/^\/find-help\?(problem=\w+&)?state=DE$/);
      expect(JSON.stringify(help), topic).not.toMatch(/575-0|clasi|cladsociety/);
    }
    expect((await find_support("tenant_rights", WASHINGTON)).unconfirmed_for).toEqual([]);
    // Another state with no legal help has nothing on file; only the held entry's own state is unconfirmed.
    const wyoming = await find_support("wage_theft", { code: "WY", name: "Wyoming" });
    expect(wyoming.unconfirmed_for).toEqual([]);
    expect(wyoming.nothing_for).toContain("Free legal help");
  });

  it("doesn't say nothing is on file when the office shows under another kind", () => {
    const office = { id: 1, name: "Legal Services of Eastern Missouri", state_code: "MO", description: null, phone: "314-555-0100", website: null, email: null, eligibility_notes: null, apply_notes: null };
    const help = arrange_help(["housing_rights", "legal", "housing"], [{ ...office, category: "legal_aid" }, { ...office, id: 2, category: "housing" }]);
    expect(names(help.state_help)).toEqual([["Free legal help", "Legal Services of Eastern Missouri"]]);
    expect(help.nothing_for).toEqual(["Renters' rights and housing complaints"]);
  });

  it("opens an address stored without https, and no file name or sentence", async () => {
    const { state_help } = await find_support("tenant_rights", { code: "AZ", name: "Arizona" });
    expect(state_help.flatMap(group => group.entries)).toMatchObject([{ name: "Southern Arizona Legal Aid (SALA)", website: "https://sazlegalaid.org" }]);
    expect(JSON.stringify(await find_support("wage_theft", WASHINGTON))).not.toContain("Wage office with");
  });

  it("leaves out offices that share one office-finder page", async () => {
    const { state_help } = await find_support("benefits_denial", WASHINGTON);
    expect(JSON.stringify(state_help)).not.toContain("Community Services Office");
  });

  it("carries no score, percent or urgency", async () => {
    expect(JSON.stringify(await find_support("tenant_rights", WASHINGTON))).not.toMatch(/score|percent|urgency|rank/i);
  });

  it("passes a failure on instead of hiding it", async () => {
    state.query.mockRejectedValueOnce(new Error("database is down"));
    await expect(find_support("tenant_rights", WASHINGTON)).rejects.toThrow("database is down");
  });
});

const RENTERS = ["Renters' rights and housing complaints", "Tenants Union of Washington State", "Washington State Human Rights Commission", "Washington State Office of the Attorney General Consumer Protection Division"];
const HOUSING = ["Housing and help with rent", "Seattle Housing Authority", "Plymouth Housing"];
const LEGAL = ["Free legal help", "Northwest Justice Project"];
const LEGAL_FOR_RENTERS = [...LEGAL, "Housing Justice Project (legal aid)"];
const LAWHELP = ["Free legal help", "LawHelp.org"];

const JOB_DISCRIMINATION = ["Job discrimination complaints", "Equal Employment Opportunity Commission", "Washington Human Rights Commission"];

/** Each topic Welcome offers, and what a person in Washington gets for it from the stored entries above. */
const WELCOME_TOPICS: Array<[topic: string, in_washington: string[][], nationwide: string[][], nothing_for: string[]]> = [
  ["tribal_housing", [RENTERS, LEGAL_FOR_RENTERS, HOUSING], [LAWHELP], []],
  ["lgbtq_housing_discrimination", [RENTERS, LEGAL_FOR_RENTERS, HOUSING], [LAWHELP], []],
  ["lgbtq_workplace_harassment",
    [LEGAL, ["Workers' rights complaints", "Washington Department of Labor and Industries"], ["Jobs and unemployment", "Washington Employment Security Department"]],
    [LAWHELP, ["Workers' rights complaints", "Wage and Hour Division"]], []],
  ["lgbtq_healthcare_denial", [["Health coverage complaints and appeals", "Washington Insurance Consumer Complaint System"], LEGAL, ["Health care and coverage", "Harborview Medical Center"]], [LAWHELP], []],
  ["parental_rights_termination", [LEGAL], [LAWHELP], []],
  ["guardianship_abuse", [LEGAL], [["Help for older adults", "AARP"], LAWHELP], ["Help for older adults"]],
  ["elder_financial_exploitation", [LEGAL], [["Help for older adults", "AARP"], LAWHELP], ["Help for older adults"]],
  ["tax_dispute", [LEGAL], [LAWHELP], []],
  ["securities_fraud", [LEGAL], [LAWHELP], []],
];

describe("the topics Welcome offers", () => {
  it.each(WELCOME_TOPICS)("%s", async (topic, in_washington, nationwide, nothing_for) => {
    const help = await find_support(topic, WASHINGTON);
    expect(help.topic_known).toBe(true);
    expect(names(help.start_with)).toEqual(topic === "lgbtq_workplace_harassment" ? [JOB_DISCRIMINATION] : []);
    expect(names(help.state_help)).toEqual(in_washington);
    expect(names(help.federal_help)).toEqual(nationwide);
    expect(help.nothing_for).toEqual(nothing_for);
  });

  it("are still on Welcome", () => {
    const welcome = readFileSync(resolve(process.cwd(), "client/src/pages/Welcome.tsx"), "utf8");
    for (const [topic] of WELCOME_TOPICS) expect(welcome).toContain(`id: "${topic}"`);
  });
});

const APPEALS = ["Benefits appeals", "Washington Office of Administrative Hearings"];
const BENEFITS = ["Benefits programs and offices", "WIC - Washington State", "Working Families Tax Credit"];
const WORK = ["Workers' rights complaints", "Washington Department of Labor and Industries"];
const WAGE_AND_HOUR = ["Workers' rights complaints", "Wage and Hour Division"];
const COVERAGE = ["Health coverage complaints and appeals", "Washington Insurance Consumer Complaint System"];
const DISABILITY = ["Disability rights", "Disability Rights Washington"];
// The network leads, because its page lists every state's own group and the box shows only the first three.
const NDRN = ["Disability rights", "National Disability Rights Network (NDRN)", "ADA National Network", "Autistic Self Advocacy Network", "Bazelon Center for Mental Health Law"];
const CONSUMER = ["Consumer complaints", "Washington State Office of the Attorney General Consumer Protection Division"];
const CFPB = ["Consumer complaints", "Consumer Financial Protection Bureau"];
const AARP = ["Help for older adults", "AARP"];

/** Each topic the intake can find or the mental health page offers, what a person in Washington gets, and the problem Find Help opens on. */
const FOUND_TOPICS: Array<[topic: string, in_washington: string[][], nationwide: string[][], problem: string | null, nothing_for?: string[]]> = [
  ["hoa_disputes", [LEGAL], [LAWHELP], null],
  ["landlord_harassment", [RENTERS, LEGAL_FOR_RENTERS, HOUSING], [LAWHELP], "housing_violation"],
  ["foreclosure_dispute", [LEGAL, CONSUMER], [LAWHELP, CFPB], null],
  ["property_rights", [LEGAL], [LAWHELP], null],
  ["mobile_home_park_dispute", [RENTERS, LEGAL_FOR_RENTERS], [LAWHELP], "housing_violation"],
  ["utility_shutoff_abuse", [["Help with utility bills", "Puget Sound Energy Assistance Programs"], LEGAL], [["Help with utility bills", "Low Income Home Energy Assistance Program"], LAWHELP], null],
  ["code_enforcement_retaliation", [LEGAL], [LAWHELP], null],
  ["short_term_rental_dispute", [CONSUMER, LEGAL], [CFPB, LAWHELP], null],
  ["benefits_overpayment_recoupment", [APPEALS, LEGAL, BENEFITS], [LAWHELP], "benefits_denial"],
  ["medicaid_ltc_eligibility", [COVERAGE, APPEALS, LEGAL], [LAWHELP], "benefits_denial"],
  ["labor_violation", [WORK, LEGAL], [WAGE_AND_HOUR, LAWHELP], null],
  ["workplace_harassment", [LEGAL, WORK], [LAWHELP, WAGE_AND_HOUR], "employment_discrimination"],
  ["gig_worker_misclassification", [WORK, LEGAL], [WAGE_AND_HOUR, LAWHELP], null],
  ["non_compete_dispute", [LEGAL], [LAWHELP], null],
  ["wage_garnishment_error", [LEGAL, CONSUMER], [LAWHELP, CFPB], null],
  ["workplace_surveillance", [WORK, LEGAL], [WAGE_AND_HOUR, LAWHELP], null],
  ["hospital_billing_abuse", [COVERAGE, CONSUMER, LEGAL], [CFPB, LAWHELP], null],
  ["medical_record_access", [LEGAL], [LAWHELP], null],
  ["disability_claim_denial", [LEGAL, BENEFITS], [LAWHELP], "benefits_denial"],
  ["prior_authorization_abuse", [COVERAGE, LEGAL], [LAWHELP], "insurance_denial"],
  ["surprise_billing", [COVERAGE, LEGAL], [LAWHELP], null],
  ["pharmacy_benefit_manager_dispute", [COVERAGE, LEGAL], [LAWHELP], null],
  ["medical_device_injury", [LEGAL], [LAWHELP], null],
  ["involuntary_hold", [DISABILITY, LEGAL], [NDRN, LAWHELP], null],
  ["polypharmacy_harm", [DISABILITY, LEGAL], [NDRN, LAWHELP], null],
  ["discharge_failure", [DISABILITY, LEGAL], [NDRN, LAWHELP], null],
  ["restraint_seclusion", [DISABILITY, LEGAL], [NDRN, LAWHELP], null],
  ["record_correction", [DISABILITY, LEGAL], [NDRN, LAWHELP], null],
  ["domestic_violence_emergency", [["Domestic violence and safety", "Washington State Coalition Against Domestic Violence"], LEGAL], [["Domestic violence and safety", "National Domestic Violence Hotline"], LAWHELP], null],
  ["foster_care", [LEGAL], [LAWHELP], null],
  ["guardianship", [LEGAL], [LAWHELP], null],
  ["family_services_failure", [LEGAL], [LAWHELP], null],
  ["child_support_modification", [LEGAL], [LAWHELP], null],
  ["adoption_disruption", [LEGAL], [LAWHELP], null],
  ["kinship_placement_dispute", [LEGAL], [LAWHELP], null],
  ["supervised_visitation_dispute", [LEGAL], [LAWHELP], null],
  ["family_separation_case", [LEGAL], [LAWHELP], null],
  ["long_term_care_neglect", [LEGAL], [AARP, LAWHELP], "elder_abuse", ["Help for older adults"]],
  ["vulnerable_adult_protection", [LEGAL], [AARP, LAWHELP], "elder_abuse", ["Help for older adults"]],
  ["medicare_elder_fraud", [LEGAL], [AARP, LAWHELP], null, ["Help for older adults"]],
  ["home_health_agency_misconduct", [DISABILITY, LEGAL], [NDRN, LAWHELP], null],
  ["bankruptcy_dispute", [LEGAL], [LAWHELP], null],
  ["financial_exploitation", [CONSUMER, LEGAL], [CFPB, LAWHELP], null],
  ["crypto_fraud", [CONSUMER, LEGAL], [CFPB, LAWHELP], null],
  ["online_marketplace_fraud", [CONSUMER, LEGAL], [CFPB, LAWHELP], null],
  ["subscription_trap_billing", [CONSUMER, LEGAL], [CFPB, LAWHELP], null],
  ["bank_account_closure", [CONSUMER, LEGAL], [CFPB, LAWHELP], null],
];

describe("the topics the intake finds and the mental health page offers", () => {
  it.each(FOUND_TOPICS)("%s", async (topic, in_washington, nationwide, problem, nothing_for = []) => {
    const help = await find_support(topic, WASHINGTON);
    expect(names(help.start_with)).toEqual(topic === "workplace_harassment" ? [JOB_DISCRIMINATION] : []);
    expect(names(help.state_help)).toEqual(in_washington);
    expect(names(help.federal_help)).toEqual(nationwide);
    expect(help.nothing_for).toEqual(nothing_for);
    expect(help.find_help_path).toBe(problem ? `/find-help?problem=${problem}&state=WA` : "/find-help?state=WA");
  });

  it("are all still found there", () => {
    const places = ["server/intake-autodetect.ts", "client/src/pages/MentalHealth.tsx"].map(file => readFileSync(resolve(process.cwd(), file), "utf8")).join("\n");
    for (const [topic] of FOUND_TOPICS) expect(places).toMatch(new RegExp(`^ +(${topic}: \\{|id: "${topic}")`, "m"));
  });

  it.each(["child_abuse", "child_endangerment", "missing_person"])("%s has no list, rather than one that doesn't fit", async topic => {
    expect(await find_support(topic, WASHINGTON)).toMatchObject({ topic_known: false, state_help: [], federal_help: [], nothing_for: [] });
  });
});

describe("the same topics outside Washington", () => {
  const place = (code: string) => ALL_PLACES.find(item => item.code === code)!;
  const labels = (groups: SupportGroup[]) => groups.map(group => group.label);

  it.each([
    ["AK", "Disability Law Center of Alaska"], ["AZ", "AZ Center for Disability Law (azdisabilitylaw.org / 602-274-6287)"], ["CT", "Disability Rights Connecticut (DRCT) — P&A Organization"],
    ["FL", "Disability Rights Florida (DRF)"], ["MA", "Disability Law Center (DLC) — MA P&A Organization"], ["NH", "Disabilities Rights Center of NH (DRC-NH) — P&A Organization"],
    ["NJ", "Disability Rights New Jersey (DRNJ) — P&A Organization"], ["RI", "RI Disability Law Center (RIDLC) — P&A Organization"], ["UT", "Disability Law Center (DLC) — Utah"], ["VT", "Disability Rights Vermont (DRVT) — P&A Organization"],
  ])("%s: a person who was restrained sees the state's own disability rights group first", async (code, group) => {
    const help = await find_support("restraint_seclusion", place(code));
    expect(names(help.state_help)[0]).toEqual(["Disability rights", group]);
    expect(names(help.federal_help)[0]).toEqual(NDRN);
    expect(help.nothing_for).not.toContain("Disability rights");
  });

  it("a state whose group isn't on file, or isn't confirmed, still gets the network that lists them all", async () => {
    for (const [code, nothing, unconfirmed] of [["NY", ["Disability rights"], []], ["DE", [], ["Disability rights"]], ["PR", [], ["Disability rights"]], ["VI", [], ["Disability rights"]]] as const) {
      const help = await find_support("involuntary_hold", place(code));
      expect(labels(help.state_help), code).not.toContain("Disability rights");
      expect(names(help.federal_help)[0], code).toEqual(NDRN);
      expect(help.nothing_for.filter(label => label === "Disability rights"), code).toEqual(nothing);
      expect(help.unconfirmed_for.filter(label => label === "Disability rights"), code).toEqual(unconfirmed);
    }
  });

  it("a shutoff leads to the national energy help everywhere, and an unchecked state number is called unconfirmed", async () => {
    for (const code of ["AL", "CO", "CT", "KY", "MI", "MN", "NC", "SC", "VA", "WI"]) {
      const help = await find_support("utility_shutoff_abuse", place(code));
      expect(names(help.federal_help)[0], code).toEqual(["Help with utility bills", "Low Income Home Energy Assistance Program"]);
      expect(labels(help.state_help), code).not.toContain("Help with utility bills");
      expect(help.unconfirmed_for, code).toContain("Help with utility bills");
    }
    expect((await find_support("utility_shutoff_abuse", place("OR"))).nothing_for).toContain("Help with utility bills");
  });

  it("only utility help reads the extra nationwide spelling", () => {
    const row = { id: 1, name: "Made-up office", description: null, category: "legal_aid", state_code: "federal_state", phone: "202-555-0100", website: null, email: null, eligibility_notes: null, apply_notes: null };
    expect(arrange_help(["legal", "utilities"], [row], WASHINGTON).federal_help).toEqual([]);
    expect(arrange_help(["utilities"], [{ ...row, category: "utility" }], WASHINGTON).federal_help).toHaveLength(1);
  });
});

describe.each(["workplace_discrimination", "lgbtq_workplace_harassment"])("%s", topic => {
  it("starts with the EEOC and the state's civil rights office, before wage and labor offices", async () => {
    const help = await find_support(topic, WASHINGTON);
    expect(names(help.start_with)).toEqual([JOB_DISCRIMINATION]);
    expect(help.start_with[0].entries.map(entry => entry.place)).toEqual(["the whole country", "Washington"]);
    expect(names(help.state_help).map(([label]) => label)).toEqual(["Free legal help", "Workers' rights complaints", "Jobs and unemployment"]);
    expect(help.nothing_for).toEqual([]);
    expect(help.find_help_path).toBe("/find-help?problem=employment_discrimination&state=WA");
  });

  it("shows an office once, though it also fits another kind", async () => {
    const help = await find_support(topic, { code: "OR", name: "Oregon" });
    expect(names(help.start_with)[0].slice(1)).toEqual(["Equal Employment Opportunity Commission", "Oregon Bureau of Labor and Industries"]);
    expect(JSON.stringify([help.state_help, help.federal_help])).not.toMatch(/Oregon Bureau|Equal Employment/);
  });

  it("finds an office filed under another category", async () => {
    const office_in = async (code: string, name: string) => (await find_support(topic, { code, name })).start_with[0].entries.slice(1);
    expect(await office_in("ID", "Idaho")).toMatchObject([{ name: "Idaho Human Rights Commission (IHRC)", website: "https://humanrights.idaho.gov" }]);
    expect(await office_in("VT", "Vermont")).toMatchObject([{ name: "VT Attorney General — Civil Rights Unit (Private Employment Discrimination)", website: "https://ago.vermont.gov/divisions/civil-rights" }]);
  });

  it("leaves out the stored words, which name only some complaints or an unchecked time limit", async () => {
    for (const place of [WASHINGTON, { code: "ID", name: "Idaho" }]) {
      for (const entry of (await find_support(topic, place)).start_with[0].entries) expect(entry).toMatchObject({ about: null, who_for: null, how_to_apply: null });
    }
  });

  it.each([["TN", "Tennessee"], ["PR", "Puerto Rico"]])("says the office in %s isn't confirmed, and still shows the EEOC", async (code, name) => {
    const help = await find_support(topic, { code, name });
    expect(names(help.start_with)).toEqual([JOB_DISCRIMINATION.slice(0, 2)]);
    expect(help.unconfirmed_for).toEqual(["Job discrimination complaints"]);
    expect(help.nothing_for).not.toContain("Job discrimination complaints");
  });

  it("opens the commission's own page in Hawaii, not the labor department's", async () => {
    const [group] = (await find_support(topic, { code: "HI", name: "Hawaii" })).start_with;
    expect(group.entries.slice(1).map(entry => entry.website)).toEqual(["https://labor.hawaii.gov/hcrc/"]);
  });

  it("still starts with the EEOC where the state's office isn't on file, and says so", async () => {
    const help = await find_support(topic, { code: "GA", name: "Georgia" });
    expect(names(help.start_with)).toEqual([JOB_DISCRIMINATION.slice(0, 2)]);
    expect(help.nothing_for).toContain("Job discrimination complaints");
    expect(names((await find_support(topic, null)).start_with)).toEqual([JOB_DISCRIMINATION.slice(0, 2)]);
  });
});

it("other work topics still start with workers' rights offices", async () => {
  for (const topic of ["wage_theft", "wrongful_termination", "workers_compensation", "unemployment_benefits"]) {
    const help = await find_support(topic, WASHINGTON);
    expect(help.start_with, topic).toEqual([]);
    expect(help.state_help[0].label, topic).toBe("Workers' rights complaints");
  }
});

/** What each topic led to before the Welcome ones came back. */
const TOPICS_BEFORE = {
  tenant_rights: "housing", housing_discrimination: "housing", eviction_defense: "housing", section8_disputes: "housing", voucher_termination: "housing",
  benefits_denial: "benefits", snap_denial: "benefits", public_assistance_dispute: "benefits", social_security_disability: "benefits", veterans_benefits: "benefits",
  workplace_discrimination: "employment", wrongful_termination: "employment", workers_compensation: "employment", wage_theft: "employment", unemployment_benefits: "employment",
  insurance_claim_denial: "healthcare", health_insurance_denial: "healthcare", medical_malpractice: "healthcare", medicaid_denial: "healthcare", medicare_denial: "healthcare",
  domestic_violence: "safety", emergency_safety: "safety", immediate_threat: "safety", human_trafficking: "safety",
  custody: "family", custody_dispute: "family", family_law: "family", child_welfare: "family", juvenile_case: "family",
  elder_abuse: "elder", eldercare: "elder", nursing_home_abuse: "elder",
  disability_rights: "disability", ada_accommodation_dispute: "disability",
  debt_collection_abuse: "consumer", predatory_lending: "consumer", consumer_fraud: "consumer", identity_theft: "consumer",
  general_legal_question: "legal", pro_se_assistance: "legal", complaint_filing: "legal", document_review: "legal", legal_research: "legal", records_request: "legal",
};

describe("what the lookup is built from", () => {
  it("keeps the 44 topics from before, with the same area for each, and the same kinds for all but job discrimination", () => {
    expect(PIPELINE_DOMAIN_MAP).toMatchObject(TOPICS_BEFORE);
    expect(Object.keys(TOPICS_BEFORE)).toHaveLength(44);
    expect(Object.keys(PIPELINE_DOMAIN_MAP)).toHaveLength(44 + WELCOME_TOPICS.length + FOUND_TOPICS.length);
    for (const [topic, area] of Object.entries(TOPICS_BEFORE)) {
      expect(kinds_for(topic), topic).toEqual({
        snap_denial: ["appeals", "food", "benefits", "legal"],
        workplace_discrimination: ["discrimination", "legal", "work_rights", "jobs"],
      }[topic] ?? KINDS_BY_DOMAIN[area]);
    }
  });

  it("has kinds for every topic", () => {
    for (const topic of Object.keys(PIPELINE_DOMAIN_MAP)) expect(kinds_for(topic), topic).not.toBeNull();
    for (const kinds of Object.values(KINDS_BY_DOMAIN)) for (const kind of kinds) expect(HELP_KINDS[kind]).toBeDefined();
  });

  it("never reads one state's spelling as another's", () => {
    const seen = new Map<string, string>();
    for (const place of ALL_PLACES) for (const spelling of new Set(state_spellings(place))) {
      expect(seen.get(spelling) ?? place.code, spelling).toBe(place.code);
      seen.set(spelling, place.code);
    }
  });

  it("takes nothing from what a person wrote", () => {
    const router = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
    const lookup = router.slice(router.indexOf("const supportMatcherRouter"), router.indexOf("  stats: publicProcedure", router.indexOf("const supportMatcherRouter")));
    expect(lookup).toContain('.use(case_access("read"))');
    expect(lookup).not.toMatch(/signal|description|urgency|danger/i);
  });
});
