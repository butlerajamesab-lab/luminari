import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => ({ query: vi.fn() }));
const reader = vi.hoisted(() => ({ query_with_diagnostics: (sql: string, params: unknown[]) => connection.query(sql, params) }));
vi.mock("../db", () => ({ ...reader, db: {}, getPool: () => connection }));
vi.mock("../db-legacy", () => reader);
import { agencyMetricsRouter } from "../routers/agency-metrics";
import { connect_discovery_office_records } from "./current-discovery-facts";
import { build_place_other_resources_sql } from "./office-place";
import { search_publishable_resource_directory } from "./resource-directory-fast-current";
import { read_current_legal_authorities, read_current_legal_authority } from "./current-legal-authority-reader";
import { get_unified_catalog_detail, get_unified_catalog_map_points, search_unified_catalog } from "./resource-directory-unified";
import { NAME_NOT_LISTED, shown_entry, shown_name, shown_name_sql, shown_saved_help, shown_text, shown_text_sql } from "./shown-entry";
import { getBoundedWorldIndex } from "./world-index-bounded";

const ADDRESS = "made.up.person@office.example.org";
const WORD_CODE = '555-0100</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:tcW w:w="2340"/>';
/** Ordinary words that only look a little like an address or a tag. */
const ORDINARY = [
  "WORK@Main Job Center", "Clinic @ School", "Info: help@office.example.org", "Rent < $900 & utilities", "Ages <18", "a:b </b>",
  "Office <w>", "", "   ",
];
/** Names that say nothing, and real ones close to them. */
const NO_NAMES = ["GU — [object Object]", "The [object Object] program", "📞 undefined", "undefined", " Undefined ", "—", "📞", "☎️ undefined."];
const SHORT_NAMES = ["211", "A+", "📞 211", "Undefined Studio", "한국 상담소", "Élan", "中心", "ʻOhana", "Центр"];
const HIDDEN = [WORD_CODE, "<w:p>", "</w14:x>", "[object Object]", "  [object Object] "];

let database: PGlite;
beforeAll(async () => {
  database = new PGlite();
  connection.query.mockImplementation((sql: string, params: unknown[]) => database.query(sql, params));
});
afterAll(() => database.close());

describe("what an entry may show", () => {
  it("keeps ordinary names and words exactly", () => {
    for (const value of [...ORDINARY, ...SHORT_NAMES]) expect([shown_name(value), shown_text(value)]).toEqual([value, value]);
  });

  it("never gives an email address or raw code as a name", () => {
    for (const value of [ADDRESS, ` ${ADDRESS} `, ...HIDDEN, ...NO_NAMES]) expect(shown_name(value)).toBe(NAME_NOT_LISTED);
    expect(shown_name(ADDRESS, { agency_key: "american_job_center", office_type: "american_job_center", city: " Springfield " })).toBe("American Job Center, Springfield");
    expect(shown_name(ADDRESS, { office_type: "field_office", city: "Springfield" })).toBe("field office, Springfield");
    // A city alone doesn't say what the place is, and a code is not a kind of office.
    expect(shown_name(ADDRESS, { office_type: "hq", city: "Springfield" })).toBe(NAME_NOT_LISTED);
  });

  it("keeps other words where the value isn't a name", () => {
    for (const value of ["—", "Hours: [object Object]"]) expect(shown_text(value)).toBe(value);
  });

  it("leaves raw code out, and an address where an address belongs", () => {
    for (const value of HIDDEN) expect(shown_text(value)).toBeNull();
    expect(shown_text(ADDRESS)).toBe(ADDRESS);
  });

  it("reads a row to any depth and changes neither the row nor its dates", () => {
    const seen_at = new Date(0);
    const row = { name: ADDRESS, email: ADDRESS, phone: WORD_CODE, seen_at, count: 3, payload: { name: ADDRESS, notes: [WORD_CODE, "Open late"] } };
    const before = structuredClone(row);
    expect(shown_entry(row)).toEqual({ name: NAME_NOT_LISTED, email: ADDRESS, phone: null, seen_at, count: 3, payload: { name: NAME_NOT_LISTED, notes: [null, "Open late"] } });
    expect(row).toEqual(before);
  });

  it("answers the same in the database", async () => {
    const offices = [
      { agency_key: "american_job_center", office_type: "american_job_center", city: "Springfield" },
      { agency_key: "american_job_center", office_type: "affiliate", city: "" }, { agency_key: "not_a_family", office_type: "field_office", city: "Springfield" },
      { agency_key: null, office_type: "va_vamc", city: "Springfield" }, { agency_key: null, office_type: null, city: null },
    ];
    for (const value of [...ORDINARY, ...SHORT_NAMES, ...HIDDEN, ...NO_NAMES, ADDRESS, ` ${ADDRESS} `]) for (const office of offices) {
      const { rows } = await database.query<any>(
        `select ${shown_name_sql("v", { agency_key: "k", office_type: "t", city: "c" })} as in_place, ${shown_name_sql("v")} as alone, ${shown_text_sql("v")} as words
           from (select $1::text v, $2::text k, $3::text t, $4::text c) x`, [value, office.agency_key, office.office_type, office.city]);
      expect(rows[0], value).toEqual({ in_place: shown_name(value, office), alone: shown_name(value), words: shown_text(value) });
    }
  });

  it("gives help saved to a case the same name", () => {
    expect(shown_saved_help({ resource_name: ADDRESS, note: ADDRESS })).toEqual({ resource_name: NAME_NOT_LISTED, note: ADDRESS });
    expect(shown_saved_help({ resource_name: null })).toEqual({ resource_name: null });
  });
});

describe("the directory, the map and places", () => {
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  beforeAll(async () => {
    await database.exec(`
      create table luminari_resource_entities (resource_entity_id uuid, canonical_id text, source_family_key text, source_table text, source_pk text, source_hash text,
        resource_name text, resource_type text, resource_category text, layer text, jurisdiction text, jurisdiction_scope text, state text, county text, city text,
        description text, eligibility_summary text, apply_notes text, service_categories text[], domains text[], metadata jsonb, verification_status text,
        promotion_status text, provenance_status text, created_at timestamptz, updated_at timestamptz);
      create table luminari_resource_publication_resolutions (resource_entity_id uuid, publication_status text);
      create table v_luminari_resource_contact_points_current_v3_13 (resource_entity_id uuid, contact_point_id text, contact_type text, contact_value text, label text,
        is_primary boolean, contact_quality text, manually_reviewed boolean, manual_source_reference text);
      create table luminari_resource_locations (location_id text, resource_entity_id uuid, address_line1 text, address_line2 text, city text, county text, state text,
        postal_code text, country text, latitude numeric, longitude numeric, coordinate_quality text);
      create table luminari_anchor_office_source_rows (resource_entity_id uuid, office_id text);
      create table gov_offices (office_id text, source_id text, source_hash8 text, provenance jsonb, agency_key text, office_type text, city text, superseded_by text, phone_raw text, email text, url text);`);
    const add = (n: number, name: string, more: Record<string, unknown> = {}) => {
      const row: Record<string, unknown> = { resource_entity_id: id(n), canonical_id: `made_up_${n}`, resource_name: name, state: "WA", ...more };
      return database.query(`insert into luminari_resource_entities (${Object.keys(row)}) values (${Object.keys(row).map((_, i) => `$${i + 1}`)})`, Object.values(row));
    };
    await add(1, ADDRESS, { city: "Springfield", metadata: { agency_key: "american_job_center", office_type: "american_job_center" }, resource_category: "employment" });
    await add(2, "help@line.example.org", { resource_category: "crisis_support", description: "[object Object]" });
    await add(3, "Clinic @ School", { resource_category: "health", description: "Rent < $900 & utilities" });
    await add(4, "desk@line.example.org", { resource_category: "housing" });
    await database.exec(`
      insert into v_luminari_resource_contact_points_current_v3_13 (resource_entity_id, contact_point_id, contact_type, contact_value, is_primary) values
        ('${id(2)}', 'a', 'phone', '${WORD_CODE}', true), ('${id(2)}', 'b', 'website', 'https://line.example.org', false), ('${id(2)}', 'c', 'email', 'help@line.example.org', false),
        ('${id(2)}', 'd', 'fax', '${WORD_CODE}', false);
      insert into luminari_resource_locations (location_id, resource_entity_id, city, state, latitude, longitude) values ('l1', '${id(1)}', 'Springfield', 'WA', 47, -122);`);
  });

  it("names the office by what its own row says", async () => {
    const { items } = await search_unified_catalog({ jurisdiction: "WA" });
    expect(items.map(item => item.resource_name).sort()).toEqual(["American Job Center, Springfield", "Clinic @ School", NAME_NOT_LISTED, NAME_NOT_LISTED]);
    expect(JSON.stringify(items)).not.toContain(ADDRESS);
    expect((await get_unified_catalog_detail(id(1)))?.source_resource_name).toBe("American Job Center, Springfield");
    expect(JSON.stringify(await get_unified_catalog_map_points({ north: 48, south: 46, east: -121, west: -123 }))).toContain("American Job Center, Springfield");
  });

  it("doesn't find the office by the address, and does find it by its shown name", async () => {
    expect((await search_unified_catalog({ query: ADDRESS })).total).toBe(0);
    expect((await search_unified_catalog({ query: "made.up" })).total).toBe(0);
    expect((await search_unified_catalog({ query: "job center" })).total).toBe(1);
  });

  it("says the phone isn't shown, and keeps the website and the office's mailbox", async () => {
    expect(await get_unified_catalog_detail(id(2))).toMatchObject({
      phone_not_shown: true, description: null,
      contacts: [{ contact_type: "email", contact_value: "help@line.example.org" }, { contact_type: "website", contact_value: "https://line.example.org" }],
    });
    expect(await get_unified_catalog_detail(id(3))).toMatchObject({ phone_not_shown: false, description: "Rent < $900 & utilities" });
  });

  it("doesn't take two entries without a name for the same place", async () => {
    const { rows } = await database.query<any>(build_place_other_resources_sql(), ["WA", "springfield", ["crisis_support", "housing", "health", "employment"], 50]);
    expect(rows.filter(row => row.resource_name === NAME_NOT_LISTED)).toHaveLength(2);
  });

  it("does the same in Discover", async () => {
    await database.exec(`insert into gov_offices (office_id, agency_key, office_type, city) values ('gof_0123456789abcdef', 'american_job_center', 'american_job_center', 'Springfield')`);
    const [office, other] = await connect_discovery_office_records([
      { source_lane: "gov_offices", source_id: "gof_0123456789abcdef", title: ADDRESS, body: "Open late", phone: WORD_CODE, email: ADDRESS },
      { source_lane: "made_up", source_id: "1", title: "Clinic @ School", body: "[object Object]", phone: "555-0100", email: null },
    ], connection as any);
    expect(office).toMatchObject({ title: "American Job Center, Springfield", body: "Open late", phone: null });
    expect(other).toMatchObject({ title: "Clinic @ School", body: null, phone: "555-0100" });
  });
});

describe("the list inside a case", () => {
  const VIEW = "v_lighthouse_resource_program_classified_v1";
  const words = "civic_object_uid object_ref source_object_type object_class target_surface run_id current_run_role current_run_engine_version current_run_completed_at artifact_key artifact_role source_locator source_content_sha256 source_candidate_hash parser_version jurisdiction state_code jurisdiction_resolution_state section_name name organization_name category layer phone email website_url address eligibility_summary apply_notes description filing_portal filing_portal_url statutory_authority deadline hours languages organization_type candidate_state source_created_at projection_state projection_version reconciled_at data_state catalog_kind reviewed_primary_category".split(" ");
  beforeAll(async () => {
    await database.exec(`create function luminari_stable_uuid_v1(text) returns uuid language sql immutable as 'select md5($1)::uuid';
      create table ${VIEW} (${words.map(word => `${word} text`)}, field_provenance jsonb, has_access_point boolean, typed_ready boolean, jurisdiction_ready boolean,
        direct_access_ready boolean, person_facing_ready boolean, source_transcription_correction jsonb, reviewed_category_memberships text[], category_review jsonb);`);
    const add = (row: Record<string, unknown>) => database.query(`insert into ${VIEW} (${Object.keys(row)}) values (${Object.keys(row).map((_, i) => `$${i + 1}`)})`, Object.values(row));
    await add({ object_ref: "made-up-line", object_class: "resource", name: "Made-up Crisis Line", category: "crisis_support", phone: WORD_CODE, website_url: "https://line.example.org", description: "[object Object]",
      field_provenance: { phone: { value: WORD_CODE } } });
    await add({ object_ref: "made-up-office", object_class: "resource", name: ADDRESS, category: "housing", phone: "206-555-0100", source_transcription_correction: { before_fields: { name: ADDRESS } } });
  });

  it("keeps the entry, leaves the code out, and puts the website first", async () => {
    const { items } = await search_publishable_resource_directory({ query: "Made-up Crisis" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ resource_name: "Made-up Crisis Line", description: null, phone_not_shown: true, contacts: [{ contact_type: "website", is_primary: true }] });
    expect(JSON.stringify(items)).not.toMatch(/w:t|object Object/);
  });

  it("never sends the address as a name, or finds the entry by it", async () => {
    const { items } = await search_publishable_resource_directory({ query: "206-555" });
    expect(items).toMatchObject([{ resource_name: NAME_NOT_LISTED, phone_not_shown: false }]);
    expect(JSON.stringify(items)).not.toContain(ADDRESS);
    for (const query of [ADDRESS, "w:tcPr", "object Object"]) expect((await search_publishable_resource_directory({ query })).items).toEqual([]);
  });
});

describe("the lists of agencies, laws and map objects", () => {
  const rows = (...found: object[]) => connection.query.mockResolvedValueOnce({ rows: found });
  const stored = { object_ref: "made-up", object_class: "agency", civic_object_uid: "1", state_code: "WA", name: ADDRESS, display_name: ADDRESS, organization_name: ADDRESS, description: "[object Object]", phone: WORD_CODE, email: ADDRESS };
  const shown = { organization_name: NAME_NOT_LISTED, description: null, phone: null, email: ADDRESS };

  it("read the same way", async () => {
    rows(stored);
    const caller = agencyMetricsRouter.createCaller({ req: { headers: {} }, res: {}, user: null } as any);
    const { items } = await caller.listCanonicalAgencies({ query: ADDRESS });
    expect(items).toMatchObject([{ ...shown, display_name: NAME_NOT_LISTED }]);

    rows({ inventory_total: 1, filtered_total: 1, held_total: 0, jurisdiction_conflict_total: 0, jurisdiction_unresolved_total: 0, items: [stored] });
    expect((await read_current_legal_authorities()).items).toMatchObject([shown]);
    rows(stored);
    expect(await read_current_legal_authority("a".repeat(64))).toMatchObject(shown);

    rows({ object_class: "agency", count: 1 });
    rows(stored);
    const { nodes } = await getBoundedWorldIndex();
    expect(nodes.find(node => node.source_id === "made-up")?.metadata).toMatchObject({ ...shown, name: NAME_NOT_LISTED });
  });
});
