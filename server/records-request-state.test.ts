import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ query: vi.fn(), db: null as any, patterns: vi.fn(async () => ({ totalRegistered: 0, results: {} })) }));
vi.mock("./db", () => ({ get db() { return state.db; } }));
vi.mock("./db-legacy", () => ({ getPool: () => ({ query: state.query }) }));
vi.mock("./pattern-detection", () => ({ runPatternDetection: state.patterns }));

import { getAgenciesForRecord, resolveAgenciesForMissingRecords } from "./akb-lookup";
import { read_case_state } from "./case-state";
import { CHECKED_RECORDS_LAWS } from "./config/checked-records-laws";
import { evaluateCaseReadiness, generateAllEligibleRequests, generateFoiaRequest } from "./foia-generator";

const database = new PGlite();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** One made-up case with an analyzed document and one important missing record. */
async function add_case(id: number, metadata: object, domain = "housing", record_type = "inspection_report") {
  await database.query("insert into cases (id, user_id, name, pipeline_type) values ($1, 7, 'Made-up case', 'housing')", [id]);
  await database.query("insert into documents (case_id, status) values ($1, 'ready')", [id]);
  await database.query("insert into case_identity_bridge values ($1, $2)", [uuid(id), id]);
  await database.query("insert into intake_sessions values ($1, 'live', 'upload', $2::jsonb, now())", [uuid(id), JSON.stringify(metadata)]);
  await database.query("insert into case_intake_links values ($1, $1, true, 'primary_projection')", [uuid(id)]);
  await database.query(
    `insert into missing_records (id, case_id, domain, record_type, label, description, severity, agency_type, foia_eligible, detected_at, updated_at)
     values ($1, $1, $2, $3, 'Inspection report', 'The last inspection report', 'important', 'City housing office', 1, 1, 1)`, [id, domain, record_type]);
}
const picked = (state_code: string) => ({ stabilization: { state_code } });
const requests = async () => (await database.query<any>("select * from foia_requests order by id")).rows;

beforeAll(async () => {
  state.db = drizzle(database);
  state.query.mockImplementation((sql: string, values: unknown[]) => database.query(sql, values));
  await database.exec(`
    create table cases (id integer primary key, user_id integer, name text, description text, status text, created_at bigint,
      updated_at bigint, domain text, container text, pipeline_type text, manual_lens_overrides text);
    create table documents (id serial primary key, case_id integer, status text);
    create table case_identity_bridge (case_uuid uuid, legacy_case_id integer);
    create table intake_sessions (intake_session_id uuid, session_type text, entry_channel text, metadata jsonb, created_at timestamptz);
    create table case_intake_links (case_uuid uuid, intake_session_id uuid, is_primary boolean, link_type text);
    create table missing_records (id integer primary key, case_id integer, domain text, record_type text, label text, description text,
      legal_basis text, severity text, agency_type text, foia_eligible integer, missing_record_status text default 'detected', detected_at bigint, updated_at bigint);
    create table foia_requests (id serial primary key, case_id integer not null, user_id integer not null, missing_record_id integer not null,
      agency_id integer, statute_id integer, domain varchar not null, record_type varchar not null, state_code varchar not null,
      request_fingerprint varchar not null, letter_content text not null, requester_name varchar, requester_address text, requester_email varchar,
      requester_phone varchar, agency_name varchar, agency_address text, agency_email varchar, foia_request_status varchar not null default 'draft',
      gating_reason text, warm_handoff boolean not null default false, warm_handoff_reason text, created_at bigint not null, updated_at bigint not null,
      submitted_at bigint, response_due_at bigint, response_received_at bigint, unique (case_id, request_fingerprint));
    create table foia_statutes (id serial primary key, state_code varchar, statute_name text, citation text, response_days integer, response_days_unit text,
      extension_rule text, appeal_deadline_days integer, appeal_note text, fee_waiver_available boolean default true,
      expedited_processing_available boolean default false, official_url text, notes text);
    create table foia_agencies (id serial primary key, state_code varchar, agency_name text, component_name text, jurisdiction_level text, address text,
      email text, phone text, website text, submission_portal text, reading_room text, submission_methods text);
    create table foia_record_types (id serial primary key, domain text, record_type text);
    create table foia_agency_records (id serial primary key, agency_id integer, record_type_id integer, statute_id integer, confidence text, notes text);
    insert into foia_statutes (state_code, statute_name, citation, response_days, response_days_unit) values
      ('WA', 'Washington stored name', 'WA stored citation', 5, 'business_days'),
      ('OR', 'Oregon stored name', 'OR stored citation', 15, 'business_days'),
      ('US', 'Federal stored name', 'US stored citation', 20, 'business_days');
    insert into foia_agencies (state_code, agency_name) values ('US', 'A federal agency'), ('WA', 'A Washington agency');
    insert into foia_record_types (domain, record_type) values ('elderabuse', 'staffing_records'), ('elderabuse', 'state_only'), ('elderabuse', 'aps_investigation');
    insert into foia_agency_records (agency_id, record_type_id, statute_id, confidence) values (1, 1, 3, 'high'), (2, 2, 1, 'high'), (1, 3, 3, 'low');
  `);
});
beforeEach(() => database.exec("truncate cases, documents, case_identity_bridge, intake_sessions, case_intake_links, missing_records; truncate foia_requests restart identity"));
afterAll(() => database.close());

describe("a records request uses the case's own state", () => {
  it("writes a Washington letter under Washington's checked law, saves it, and marks the record asked for", async () => {
    await add_case(1, picked("WA"));
    const result = await generateFoiaRequest(1, 1, 7);
    expect(result).toMatchObject({ success: true, requestId: 1 });
    expect(result.letterContent).toContain("Washington Public Records Act (chapter 42.56 RCW)");
    expect(result.letterContent).toContain("within 5 business days");
    expect(result.letterContent).toContain("Dear Public Records Officer:");
    expect(result.letterContent).toContain("Under RCW 42.56.120(2)(f), please send me a summary of any charges before you make copies");
    expect(await requests()).toMatchObject([{ state_code: "WA", statute_id: 1, request_fingerprint: result.fingerprint }]);
    const record = await database.query<any>("select missing_record_status from missing_records where id = 1");
    expect(record.rows[0].missing_record_status).toBe("requested");
  });

  it.each([
    ["a state whose law hasn't been checked", picked("OR"), "Lighthouse hasn't checked Oregon's public records law yet, so no letter was written."],
    ["a place with no law on file", picked("PR"), "Lighthouse has no public records law on file for Puerto Rico, so no letter was written."],
    ["no state", {}, "This case has no state set, so no letter was written. Set the state under Case settings, then try again."],
    ["a case confirmed as something other than a state", { ...picked("WA"), last_governed_execution: { jurisdiction: "Tribal jurisdiction" } },
      "This case has no state set, so no letter was written. Set the state under Case settings, then try again."],
  ])("writes nothing for %s, and says why", async (_label, metadata, reason) => {
    await add_case(2, metadata);
    const readiness = await evaluateCaseReadiness(2);
    expect(readiness.ready).toBe(false);
    expect(readiness.eligibleRecords).toEqual([]);
    expect(readiness.blocked_records).toEqual([{ id: 2, label: "Inspection report", reason }]);
    expect(await generateFoiaRequest(2, 2, 7)).toMatchObject({ success: false, error: reason });
    expect((await generateAllEligibleRequests(2, 7)).generated).toEqual([]);
    expect(await requests()).toEqual([]);
  });

  it("uses the state confirmed for the last review over the one picked at intake", async () => {
    await add_case(3, { ...picked("OR"), last_governed_execution: { jurisdiction: "Washington" } });
    expect(await read_case_state(3)).toEqual({ code: "WA", name: "Washington" });
  });

  it("asks a federal agency under the federal act, and keeps the case's state in the fingerprint", async () => {
    await add_case(4, picked("OR"), "elderabuse", "staffing_records");
    await add_case(5, picked("WA"), "elderabuse", "staffing_records");
    const oregon = await generateFoiaRequest(4, 4, 7);
    const washington = await generateFoiaRequest(5, 5, 7);
    expect(oregon.letterContent).toContain("Freedom of Information Act (5 U.S.C. § 552)");
    expect(oregon.letterContent).toContain("within 20 business days");
    expect(oregon.letterContent).not.toContain("Washington");
    expect(oregon.fingerprint).not.toBe(washington.fingerprint);
    expect((await requests()).map(row => row.state_code)).toEqual(["OR", "WA"]);
  });

  it("never puts the federal fee waiver in a Washington letter, even when one is asked for", async () => {
    await add_case(8, picked("WA"));
    expect((await evaluateCaseReadiness(8)).can_ask_fee_waiver).toBe(false);
    const { letterContent } = await generateFoiaRequest(8, 8, 7, undefined, true);
    expect(letterContent).not.toMatch(/waive|public interest|FOIA/i);
  });

  it("asks a federal agency for a fee waiver only when the person chose to", async () => {
    await add_case(9, picked("WA"), "elderabuse", "staffing_records");
    await add_case(10, picked("WA"), "elderabuse", "staffing_records");
    expect((await evaluateCaseReadiness(9)).can_ask_fee_waiver).toBe(true);
    expect((await generateFoiaRequest(9, 9, 7)).letterContent).not.toMatch(/waive/i);
    expect((await generateAllEligibleRequests(10, 7, undefined, true)).generated[0].letterContent).toContain("I ask that you waive the fees for this request.");
  });

  it("lists named offices for the missing records page, with a law only where it was checked", async () => {
    expect(await resolveAgenciesForMissingRecords("elderabuse", [{ recordType: "staffing_records" }, { recordType: "aps_investigation" }], "WA")).toMatchObject([
      { record_type: "staffing_records", offices: [{ agency_name: "A federal agency", law: { citation: "5 U.S.C. § 552", response_days: 20 } }] },
      { record_type: "aps_investigation", offices: [] },
    ]);
    const oregon_agency = await resolveAgenciesForMissingRecords("elderabuse", [{ recordType: "state_only" }], "OR");
    expect(oregon_agency[0].offices).toEqual([]);
  });

  it("never sends one state's case to another state's agency", async () => {
    const matches = await getAgenciesForRecord("elderabuse", "state_only", "OR");
    expect(matches.map(match => [match.agency, match.statute?.stateCode])).toEqual([[null, "OR"]]);
  });

  it("uses the state's own law where the federal agency is only a weak match", async () => {
    const matches = await getAgenciesForRecord("elderabuse", "aps_investigation", "WA");
    expect(matches.map(match => [match.agency, match.statute?.stateCode])).toEqual([[null, "WA"]]);
  });

  it("doesn't offer a record it has already asked for, agency known or not", async () => {
    for (const [id, domain, record_type] of [[6, "housing", "inspection_report"], [7, "elderabuse", "staffing_records"]] as const) {
      await add_case(id, picked("WA"), domain, record_type);
      expect((await evaluateCaseReadiness(id)).eligibleRecords).toHaveLength(1);
      await generateFoiaRequest(id, id, 7);
      await database.query("update missing_records set missing_record_status = 'detected' where id = $1", [id]);
      expect((await evaluateCaseReadiness(id)).eligibleRecords).toEqual([]);
      expect(await generateFoiaRequest(id, id, 7)).toMatchObject({ success: false, error: "A FOIA request for this record type already exists for this case" });
    }
  });

  it("lists only laws with an official source and a date", () => {
    for (const law of CHECKED_RECORDS_LAWS) {
      expect(law.source_url).toMatch(/^https:\/\/([a-z0-9-]+\.)*(gov|us)\//);
      expect(law.checked_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
