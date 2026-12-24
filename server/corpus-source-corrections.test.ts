import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { apply_source_corrections } from "./services/corpus-source-corrections";
import { parseDocxStructuredCandidates } from "./services/fresh-corpus-reconciliation-v1";

// Text below is copied from the v3_13 workbook and the New Jersey Word file.
const WORKBOOK = "State Enriched Registry bucket/luminari_resource_directory_v3_13.xlsx";
const NEW_JERSEY_FILE = "State Enriched Registry bucket/luminari-new-jersey-ENRICHED-PASS3-2026.docx";
const source_document_id = "luminari-new-jersey-ENRICHED-PASS3-2026";

const alert_title = "UI — $875/WEEK HIGHEST IN REGISTRY, 7-DAY APPEAL: TIED SHORTEST";
const alert_body = "Duration: up to 26 weeks. The 7-day appeal deadline from mailing is tied with Georgia for the shortest in the registry. This extreme contrast — highest benefit, shortest appeal window — creates a critical trap. At intake for any NJ UI denial: contact legal aid within 3 DAYS of receiving the denial. Once the 7-day window closes, appeal rights at that level are permanently forfeited.";

function correct_row(row: Record<string, string>, name = "") {
  return apply_source_corrections(WORKBOOK, { name, payload: { row, cells: [{ value: Object.values(row)[0] }] } });
}

describe("known errors in the registry source files", () => {
  it("gives New Jersey workers 21 days and employers 7", () => {
    const result = correct_row({ title: alert_title, body: alert_body, source_document_id }, alert_title);
    const row = result.payload.row as Record<string, string>;
    expect(result.name).toBe("UI — $875/WEEK HIGHEST IN REGISTRY, 21-DAY APPEAL FOR WORKERS, 7 FOR EMPLOYERS");
    expect(row.body).toContain("Workers have 21 calendar days from the mailing date to appeal. Employers have 7 calendar days");
    expect(row.body).not.toMatch(/7-day|3 days|shortest|Georgia/i);
  });

  it("corrects the workflow steps, whichever column names the source document", () => {
    const deadline = "⚠ FATAL: UI: 7 DAYS — FATAL · Benefits: 20 days — FATAL";
    const corrected = "⚠ FATAL: UI: 21 DAYS FOR WORKERS — FATAL · Benefits: 20 days — FATAL";
    expect(correct_row({ deadline, source_document_id }).payload.row).toMatchObject({ deadline: corrected });
    expect(correct_row({ deadline, _source_file: `${source_document_id}.docx` }).payload.row).toMatchObject({ deadline: corrected });
  });

  it("corrects rows that carry the state code but not the document name", () => {
    const row = { title: alert_title, category: "22965", jurisdiction_code: "NJ" };
    expect(correct_row(row, alert_title).name).toContain("21-DAY APPEAL FOR WORKERS");
    expect(correct_row({ ...row, jurisdiction_code: "GA" }, alert_title).name).toBe(alert_title);
  });

  it("keeps the original cells and records which law the correction rests on", () => {
    const { payload } = correct_row({ title: alert_title, source_document_id });
    expect(payload.cells).toEqual([{ value: alert_title }]);
    expect(payload.source_corrections).toEqual([{
      id: "new-jersey-unemployment-appeal-days",
      authority: expect.stringContaining("43:21-6(b)(1)"),
    }]);
  });

  it("leaves other documents and other New Jersey rows exactly as they were", () => {
    const georgia = { name: alert_title, payload: { row: { title: alert_title, source_document_id: "luminari-georgia-ENRICHED-PASS3-2026" } } };
    expect(apply_source_corrections(WORKBOOK, georgia)).toBe(georgia);
    const benefits = { name: "Benefits: 20 days", payload: { row: { deadline: "Benefits: 20 days", source_document_id } } };
    expect(apply_source_corrections(WORKBOOK, benefits)).toBe(benefits);
  });

  it("keeps Washington's agency deadlines apart from the limit for suing in court", () => {
    const source_document_id = "luminari-washington-ENRICHED-PASS3-2026";
    const deadlines = "SNAP/Apple Health: 90 days · UI: 30 days · WA PFML: 20 days · WLAD/WSHRC: 3 years (longest in registry) · WMWA wages: 3 years";
    expect(correct_row({ value: deadlines, source_document_id }).payload.row).toMatchObject({
      value: "SNAP/Apple Health: 90 days · UI: 30 days · WA PFML: 20 days · WSHRC complaint: 6 months (1 year for housing or pregnancy) · WLAD lawsuit in court: 3 years · WMWA wages: 3 years",
    });
    const filing = correct_row({
      deadline: "3 YEARS from last discriminatory act",
      agency_contact: "WSHRC: 800-233-3247 hr.wa.gov",
      source_document_id,
    }).payload.row;
    expect(filing).toMatchObject({
      deadline: "6 MONTHS from last discriminatory act (1 year if pregnancy-related)",
      agency_contact: "WSHRC: 800-233-3247 hum.wa.gov",
    });
    const seattle = "3 YEARS — same as WLAD; broader Seattle coverage";
    expect(correct_row({ deadline: seattle, source_document_id }).payload.row)
      .toMatchObject({ deadline: "1.5 YEARS from the last act (employment); broader Seattle coverage" });
  });

  it("gives Washington's wages for both years and the current unemployment maximum", () => {
    const source_document_id = "luminari-washington-ENRICHED-PASS3-2026";
    const profile = correct_row({
      min__wage: "$16.66/hr statewide (2025) · Seattle: $20.17/hr · SeaTac: $20.17/hr",
      state: "$1,019/week · 26 weeks (among highest in registry)",
      source_document_id,
    }).payload.row as Record<string, string>;
    expect(profile.min__wage).toMatch(/^\$17\.13\/hr statewide \(2026\) · \$17\.73\/hr from Jan 1, 2027 · Seattle: \$21\.30/);
    expect(profile.min__wage).toContain("SeaTac hospitality and transportation workers: $20.74/hr (2026), $21.47/hr from Jan 1, 2027");
    expect(profile.state).toBe("$1,208/week for claims opened since July 5, 2026 · up to 26 weeks");
  });

  it("applies every correction a Washington sentence needs, and records each one", () => {
    const source_document_id = "luminari-washington-ENRICHED-PASS3-2026";
    const text = "Within WLAD 3-year SOL. WMWA minimum wage ($16.66)";
    const eligibility_summary = "up to $1,019/week, 26 weeks.";
    const result = apply_source_corrections(WORKBOOK, { eligibility_summary, payload: { row: { text, source_document_id } } });
    expect((result.payload.row as Record<string, string>).text)
      .toBe("WSHRC complaint: within 6 months · WLAD lawsuit in court: within 3 years. WMWA minimum wage ($17.13 in 2026, $17.73 from Jan 1, 2027)");
    expect(result.eligibility_summary).toContain("up to $1,208/week for claims opened since July 5, 2026");
    expect((result.payload.source_corrections as { id: string }[]).map(({ id }) => id).sort())
      .toEqual(["washington-civil-rights-deadlines", "washington-wages-and-unemployment"]);
  });

  it("gives Washington's child abuse line its real number, with the regional lines beside it", () => {
    const row = {
      contact: "800-END-HARM = 800-363-4276 (24/7) dcyf.wa.gov",
      complaint_path_sol: "dcyf.wa.gov — ICWA: tribal notification required for all 29 WA federally recognized tribal members in child welfare proceedings.",
      source_document_id: "luminari-washington-ENRICHED-PASS3-2026",
    };
    const result = apply_source_corrections(WORKBOOK, { phone: "800-363-4276", payload: { row } });
    const fixed = result.payload.row as Record<string, string>;
    expect(result.phone).toBe("866-363-4276");
    expect(fixed.contact).toBe("866-363-4276 dcyf.wa.gov");
    expect(fixed.complaint_path_sol).toMatch(/King County: 800-609-8764.*ICWA: tribal notification required/);
    // Other states' files use the same sentence for their own agencies.
    const what_to_report = "What to report: Child abuse/neglect, ICWA violations, CPS worker misconduct";
    expect(correct_row({ what_to_report, source_document_id: "luminari-oregon-ENRICHED-PASS3-2026" }).payload.row).toMatchObject({ what_to_report });
  });

  it("names the Human Rights Commission's site, with the date it was read", () => {
    const value = "June 2026 — app.leg.wa.gov, washingtonconnection.org, lni.wa.gov, hr.wa.gov, esd.wa.gov, insurance.wa.gov, eeoc.gov, dol.gov";
    const row = correct_row({ value, jurisdiction_code: "WA" }).payload.row as Record<string, string>;
    expect(row.value).toContain("December 24, 2026 — hum.wa.gov");
    expect(row.value).not.toMatch(/\bhr\.wa\.gov/);
    const contact = { website_url: "hr.wa.gov", address: "Olympia 98504 · hr.wa.gov", payload: { row: { jurisdiction_code: "WA" } } };
    expect(apply_source_corrections(WORKBOOK, contact)).toMatchObject({ website_url: "hum.wa.gov", address: "Olympia 98504 · hum.wa.gov" });
  });

  it("says the Commission's questionnaire doesn't save your place, and says it only for the Commission", () => {
    const source_document_id = "luminari-washington-ENRICHED-PASS3-2026";
    const words = "Start early. Sending the questionnaire does not save your place. The Commission has to finish its intake, and you have to sign the charge, before the limit runs out.";
    const row = correct_row({
      job: "File WSHRC (Admin Route) — 3-Year SOL\nWA State Human Rights Commission: 800-233-3247\n711 S Capitol Way Ste 402, Olympia WA 98504\nhr.wa.gov\n3-year SOL. WSHRC workshares with EEOC. Covers all WLAD protected classes.",
      housing: "WA State Human Rights Commission (WSHRC): 800-233-3247 — 3-year SOL\nSeattle SCHR: 206-684-4500 — 3-year SOL\nHUD: 800-669-9777 — 1-year deadline",
      federal: "Required before federal lawsuit. Workshares with WSHRC. 300-day federal window.",
      source_document_id,
    }).payload.row as Record<string, string>;
    expect(row.job).toContain(`6 months from the last act (1 year if pregnancy-related). ${words} WSHRC workshares with EEOC.`);
    expect(row.housing).toBe(`WA State Human Rights Commission (WSHRC): 800-233-3247 — 1-year deadline. ${words}\nSeattle SCHR: 206-684-4500 — 1-year deadline\nHUD: 800-669-9777 — 1-year deadline`);
    expect(row.federal).toBe("Required before federal lawsuit. Workshares with WSHRC. 300-day federal window.");
  });

  it("gives each Washington legal help office its own number, in sheets that name no document", () => {
    const old_number = "206-267-7090";
    const correct = (name: string, row: Record<string, string>) =>
      apply_source_corrections(WORKBOOK, { name, phone: old_number, payload: { row: { phone: old_number, ...row } } });
    const tenant = "206-580-0762";
    expect(correct("Tenant Law Center (Section 8 + benefits)", {})).toMatchObject({ phone: tenant, payload: { row: { phone: tenant } } });
    expect(correct("78", { program_name: "Tenant Law Center" })).toMatchObject({ phone: tenant });
    expect(correct("2222", { org_code: "WAREG-078" })).toMatchObject({ phone: tenant });
    const housing = "206-267-7100";
    expect(correct("Housing Justice Project (eviction defense)", {})).toMatchObject({ phone: housing, payload: { row: { phone: housing } } });
    // The shared list keeps the Housing Justice Project's number, though it names the Tenant Law Center too.
    expect(correct("Housing Justice Project", { notes: `Also: Tenant Law Center. Call ${old_number}` }).payload.row)
      .toMatchObject({ notes: `Also: Tenant Law Center. Call ${housing}` });
    const yakima = { name: "78", phone: "509-865-5200", payload: { row: { contact: "Columbia Legal: 509-865-5200" } } };
    expect(apply_source_corrections(WORKBOOK, yakima)).toMatchObject({ phone: "509-575-5593", payload: { row: { contact: "Columbia Legal: 509-575-5593" } } });
    const other = { name: "Tenant Law Center", phone: "206-267-7000", payload: { row: { phone: "206-267-7000" } } };
    expect(apply_source_corrections(WORKBOOK, other)).toBe(other);
  });

  it("gives each Washington legal help office its own address and website, in sheets that name no document", () => {
    const correct = (name: string, row: Record<string, string>) =>
      apply_source_corrections(WORKBOOK, { name, payload: { row } }).payload.row as Record<string, string>;
    expect(correct("Tenant Law Center (Section 8 + benefits)", { website: "https://tenantlawcenter.org" }).website)
      .toBe("https://ccsww.org/services/tenant-law-center/");
    const housing = correct("Housing Justice Project", { website: "https://tenantlawcenter.org", address: "1108 8th Ave, Seattle WA 98101 (King County Courthouse)" });
    expect(housing.website).toBe("https://www.kcba.org/?pg=Housing-Justice-Project");
    expect(housing.address).toContain("516 Third Avenue, Room W314");
    expect(housing.address).toContain("401 Fourth Avenue North, Room 1281, Kent");
    // The sentence is matched with the number the phone entry has already corrected.
    expect(correct("Wage theft", { note: "Eastern WA farmworkers: Columbia Legal Services (509-865-5200) FIRST." }).note)
      .toBe("Farmworkers: Northwest Justice Project farmworker unit (888-201-1018) first.");
  });

  it("leaves Washington's court limit, wage limit and the DC file alone", () => {
    const deadline = "3-year WLAD SOL for private action";
    const source_document_id = "luminari-washington-ENRICHED-PASS3-2026";
    for (const row of [
      { deadline, source_document_id },
      { deadline: "Within WMWA 3-year SOL", source_document_id },
      { deadline: "3 YEARS from last discriminatory act", source_document_id: "luminari-washington-dc-ENRICHED-PASS3-2026-1" },
    ]) expect(correct_row(row).payload.row).toEqual(row);
  });

  it("is applied when the New Jersey Word file is imported, with the original excerpt kept", async () => {
    const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
    const notes = "myunemployment.nj.gov — file online. CRITICAL: 7-DAY APPEAL DEADLINE from mailing — contact LSNJ (888-576-5529) within 3 days of any denial.";
    const zip = new JSZip();
    zip.file("word/document.xml", `<w:document xmlns:w="urn:test"><w:body><w:tbl>
      <w:tr>${["Program", "Layer", "Phone / Contact", "Eligibility", "Apply / Notes"].map(cell).join("")}</w:tr>
      <w:tr>${["NJ Unemployment Compensation (NJ DOL)", "State", "609-292-2460", "Workers who lost job through no fault", notes].map(cell).join("")}</w:tr>
    </w:tbl></w:body></w:document>`);
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const [program] = await parseDocxStructuredCandidates({
      runId: "11111111-1111-4111-8111-111111111111",
      artifact: { artifact_key: NEW_JERSEY_FILE, object_name: "luminari-new-jersey-ENRICHED-PASS3-2026.docx", jurisdiction_hint: "NJ" },
      contentSha256: "a".repeat(64),
      text: "",
    } as any, buffer);
    expect(program.apply_notes).toContain("21-DAY APPEAL DEADLINE for workers, from mailing");
    expect(program.raw_excerpt).toContain("7-DAY APPEAL DEADLINE from mailing");
    expect(program.state_code).toBe("NJ");
  });
});
