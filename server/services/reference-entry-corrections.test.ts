import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ADULT_ABUSE_LINES, correct_reference_entry } from "./reference-entry-corrections";

/** The entries below are the stored ones, read from the live directory on 2026-12-24. */
describe("adult abuse entries", () => {
  it.each([
    ["GA", "Georgia DFCS — APS (24/7)", "855-422-4453", "Georgia DFCS — APS", "866-552-4464, then press 3"],
    ["MS", "Mississippi APS — Adult Protective Services", "800-222-8000", "Mississippi APS — Adult Protective Services", "844-437-6282"],
    ["OH", "Ohio APS — Adult Protective Services (24/7)", "855-642-4453", "Ohio APS — Adult Protective Services", "855-644-6277"],
  ])("%s: the agency entry gives the adult line", (jurisdiction_code, display_name, phone, shown_name, shown_phone) => {
    expect(correct_reference_entry({ jurisdiction_code, display_name, phone })).toMatchObject({ display_name: shown_name, phone: shown_phone });
  });

  it.each([
    ["GA", "GA APS: 855-422-4453 (24/7)\nCounty DFCS: 877-423-4746", "GA APS: 866-552-4464, then press 3\nCounty DFCS: 877-423-4746"],
    ["IL", "IL APS: 800-252-2873 (24/7)", "IL APS: 866-800-1409 (24/7)"],
    ["MS", "MS APS: 800-222-8000 (24/7)", "MS APS: 844-437-6282"],
    ["MS", "800-222-8000 (24/7)\nmdhs.ms.gov/aps", "800-222-8000 (24/7)\nmdhs.ms.gov/aps"],
    ["OH", "Ohio APS: 855-642-4453 (24/7)", "Ohio APS: 855-644-6277"],
  ])("%s: a contact line, %j", (state_code, phone, shown) => {
    expect(correct_reference_entry({ state_code, name: `luminari-${state_code}-ENRICHED-PASS3-2026`, phone }).phone).toBe(shown);
  });

  it("reads the office's name from the lines above the number", () => {
    const description = "Oversight Body\nGeorgia DFCS — APS (24/7)\nPrimary — APS\n855-422-4453 (24/7)\ndfcs.georgia.gov\nAbuse of vulnerable adults in any setting\n24/7 intake. APS investigates within 24–72 hours.\nGA DCH — HFRD (Facility Licensing)\n404-657-5700";
    expect(correct_reference_entry({ state_code: "GA", description }).description).toBe(
      "Oversight Body\nGeorgia DFCS — APS\nPrimary — APS\n866-552-4464, then press 3\ndfcs.georgia.gov\nAbuse of vulnerable adults in any setting\nIntake. APS investigates within 24–72 hours.\nGA DCH — HFRD (Facility Licensing)\n404-657-5700",
    );
  });

  it("shows both numbers, labeled, where one entry serves children and adults", () => {
    const georgia = correct_reference_entry({ state_code: "GA", description: "Georgia Child Abuse Hotline (also takes adult reports): 855-422-4453 (24/7)" }).description;
    expect(georgia).toContain("adult abuse 866-552-4464, then press 3; child abuse 855-422-4453");
    const illinois = correct_reference_entry({ state_code: "IL", description: "Illinois APS: through local DCFS / DHS office or 24/7 child/adult abuse hotline: 800-252-2873" }).description;
    expect(illinois).toContain("adult abuse 866-800-1409; child abuse 800-252-2873");
  });

  it.each(Object.entries(ADULT_ABUSE_LINES))("%s: the child line stays on every child entry", (state_code, { child }) => {
    for (const entry of [
      { state_code, name: "DFCS — ICWA / Child Welfare", phone: child, description: "What to report: Child abuse/neglect, ICWA violations" },
      { state_code, name: "Department of Medicaid", phone: `Member services 800-226-0768 | Child abuse hotline ${child} (24 hrs)`, description: null },
      { state_code, name: "Entity Type: FAMILY COURT", phone: null, description: `DFCS / Child Welfare + ICWA\nState — ICWA + CPS\n${child} (24/7 hotline)` },
      { state_code, name: "Key contacts", phone: `601-359-4500 | ${child}`, description: null },
    ]) expect(correct_reference_entry(entry)).toEqual(entry);
  });

  it("leaves another state's entry alone", () => {
    const entry = { state_code: "TX", name: "Texas APS", phone: "855-422-4453" };
    expect(correct_reference_entry(entry)).toBe(entry);
  });
});

describe("Washington's child abuse line", () => {
  it.each([
    ["800-363-4276", "866-363-4276"],
    ["(800) 363-4276", "(866) 363-4276"],
    ["1-800-363-4276", "1-866-363-4276"],
    ["800-END-HARM = 800-363-4276 (24/7)\ndcyf.wa.gov", "866-END-HARM = 866-363-4276 (24/7)\ndcyf.wa.gov"],
    ["866-363-4276", "866-363-4276"],
    ["800-363-42761", "800-363-42761"],
  ])("%j", (phone, shown) => {
    const entry = { jurisdiction_code: "WA", display_name: "DCYF — Child Welfare + ICWA", phone };
    expect(correct_reference_entry(entry).phone).toBe(shown);
    expect(entry.phone).toBe(phone);
  });
});

it("is used only where our own agency entries are read", () => {
  const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
  for (const file of ["server/routers/agency-metrics.ts", "server/services/world-index-bounded.ts"]) expect(read(file), file).toContain("correct_reference_entry");
  for (const file of ["server/_core/trpc.ts", "server/_core/index.ts", "server/core/index.ts", "server/document-export-service.ts"]) expect(read(file), file).not.toContain("reference-entry-corrections");
});
