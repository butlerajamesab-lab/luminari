import { describe, expect, it } from "vitest";
import { apply_entry_contacts } from "./services/corpus-entry-contacts";
import { apply_source_corrections } from "./services/corpus-source-corrections";
import { xlsxCandidate } from "./services/fresh-corpus-reconciliation-v1";

// Rows below are copied from the v3_13 workbook and the Connecticut Word file.
const WORKBOOK = "State Enriched Registry bucket/luminari_resource_directory_v3_13.xlsx";
const CONNECTICUT_FILE = "State Enriched Registry bucket/luminari-CONNECTICUT-RESOURCE-DIRECTORY-2026.docx";

function imported_row(sheet: string, row: number, values: Record<string, string>) {
  return xlsxCandidate({
    runId: "11111111-1111-4111-8111-111111111111",
    artifact: { artifact_key: WORKBOOK, object_name: "luminari_resource_directory_v3_13.xlsx", jurisdiction_hint: null },
    contentSha256: "a".repeat(64),
    text: "",
  } as any, {
    sheet, row, headers: Object.keys(values), values,
    cells: {}, source_values: [], row_role: "data", header_state: "typed_header",
  } as any);
}

const program_row = (program_name: string, extra: Record<string, string> = {}) => ({
  program_uuid: "1e4b14c3-ed5d-5134-a9f8-3bea94a37ceb", program_name, jurisdiction_code: "US",
  source_document_id: "luminari-benefits-registry-national", ...extra,
});

describe("contacts for entries whose source row gives none", () => {
  it("gives a crisis line its title, number and website when the workbook is imported", () => {
    const hotline = imported_row("program_master", 450, program_row("National Human Trafficking Hotline", {
      administering_agency: "Polaris Project", application_summary: "1-888-373-7888 or text 233733",
    }));
    expect(hotline).toMatchObject({
      name: "National Human Trafficking Hotline",
      phone: "888-373-7888",
      website_url: "https://humantraffickinghotline.org/en",
      apply_notes: "Call 888-373-7888, any hour, or text 233733.",
    });
    expect(hotline.payload.source_corrections).toEqual([{
      id: "human-trafficking-hotline-contact",
      authority: "https://humantraffickinghotline.org/en, opened December 24, 2026",
    }]);
    expect(hotline.raw_excerpt).toContain("1-888-373-7888 or text 233733");
  });

  it("gives no number to call for a service that only takes texts", () => {
    const texts = imported_row("benefits_program_master", 234, program_row("Crisis Text Line"));
    expect(texts.phone).toBeNull();
    expect(texts.apply_notes).toContain("Text HOME to 741741");
  });

  it("says so when a shelter's number is not confirmed, and keeps our record's own words", () => {
    const center = imported_row("substrate_az_program", 117, {
      program_id: "PROG_0115", name: "Southern Arizona Center Against Sexual Assault (SACASA)",
      state: "AZ", apply_notes_raw: "sacasa.org",
    });
    expect(center.phone).toBeNull();
    expect(center.apply_notes).toMatch(/^We have not confirmed a phone number for this place\. In danger now, call 911\./);
    expect(center.apply_notes).toMatch(/Our record says: sacasa\.org$/);
  });

  it("replaces a row number left in the phone column, and leaves a real phone alone", () => {
    const shelter = (phone: string) => ({
      source_locator: "xlsx:resource_master:row:801", name: "Maine Coalition to End Domestic Violence (MCEDV)",
      phone, apply_notes: null, payload: { row: { organization_name: "Maine Coalition to End Domestic Violence (MCEDV)" } },
    });
    expect(apply_entry_contacts(WORKBOOK, shelter("4638"))).toMatchObject({
      phone: null, apply_notes: expect.stringContaining("National Domestic Violence Hotline, any hour: 800-799-7233."),
    });
    // 207-555-0100 is a reserved example number.
    const with_phone = shelter("207-555-0100");
    expect(apply_entry_contacts(WORKBOOK, with_phone)).toBe(with_phone);
  });

  it("leaves other entries, and the same title on other sheets, exactly as they were", () => {
    const row = program_row("Trans Lifeline");
    const elsewhere = { source_locator: "xlsx:signal_master:row:4", name: "Trans Lifeline", phone: null, payload: { row } };
    expect(apply_entry_contacts(WORKBOOK, elsewhere)).toBe(elsewhere);
    const other = { source_locator: "xlsx:program_master:row:4", name: "SNAP", phone: null, payload: { row: program_row("SNAP") } };
    expect(apply_entry_contacts(WORKBOOK, other)).toBe(other);
  });
});

describe("Connecticut's Commission on Human Rights and Opportunities", () => {
  const description = "Enforces Connecticut's Fair Employment Practices Act (FEPA — CGS § 46a-60 et seq.) and Human Rights and Opportunities Act (Chapter 814c). SOL: 180 DAYS from discriminatory act. Unique: CT CHRO covers employers with 3+ employees (broader than federal 15+ threshold).";
  const word_entry = {
    source_locator: "lines:242-254", name: "450 Columbus Boulevard Suite 2, Hartford CT 06103", phone: null,
    website_url: "https://portal.ct.gov/chro/services/file-a-complaint", apply_notes: null, description, payload: {},
  };
  const both = <T extends typeof word_entry>(artifact_key: string, entry: T) =>
    apply_entry_contacts(artifact_key, apply_source_corrections(artifact_key, entry));

  it("gives 300 days, the phone and the page that opens, from the Word file", () => {
    const result = both(CONNECTICUT_FILE, word_entry);
    expect(result.phone).toBe("860-541-3400");
    expect(result.website_url).toBe("https://portal.ct.gov/chro/file-complaint");
    expect(result.description).toContain("File with CHRO within 300 days of the discriminatory act");
    expect(result.description).toContain("For housing, an older CHRO leaflet still online says 180 days");
    expect(result.description).not.toContain("SOL: 180 DAYS");
    expect(result.apply_notes).toContain("does not count as filing");
    expect((result.payload as any).source_corrections.map(({ id }: { id: string }) => id))
      .toEqual(["connecticut-civil-rights-deadline", "connecticut-human-rights-commission-contact"]);
  });

  it("finds the same office in the workbook by its code", () => {
    const office = imported_row("bucket_resource", 276, {
      org_code: "CT-CHRO", org_name: "CT Commission on Human Rights & Opportunities (CHRO) — Civil Rights Gateway",
      what_it_does: description,
    });
    expect(office.phone).toBe("860-541-3400");
    expect((office.payload.row as Record<string, string>).what_it_does).toContain("within 300 days");
  });

  it("leaves the same sentence alone in another state's file", () => {
    const sentence = "RSA 354-A. SOL: 180 DAYS from discriminatory act.";
    const new_hampshire = { ...word_entry, website_url: "https://www.nh.gov", description: sentence };
    expect(both("State Enriched Registry bucket/luminari-NEW-HAMPSHIRE-RESOURCE-DIRECTORY-2026.docx", new_hampshire))
      .toBe(new_hampshire);
  });
});
