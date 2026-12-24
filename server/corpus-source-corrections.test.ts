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
    expect(payload.source_correction).toMatchObject({
      id: "new-jersey-unemployment-appeal-days",
      authority: expect.stringContaining("43:21-6(b)(1)"),
    });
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
