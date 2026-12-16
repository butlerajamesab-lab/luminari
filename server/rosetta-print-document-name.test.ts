import { describe, expect, it } from "vitest";
import {
  print_reference_date,
  rosetta_print_document_name,
} from "./rosetta-print-document-name";

// Real Docket rows: Minnesota HF1082 (bill 1972723) text prints 1-6, and
// Colorado HB1069 (text:2095488:3334410), whose LegiScan date is 1969-12-31.
const HF1082_TITLE =
  "Public safety; time extended to use appropriations; public safety officer and survivor ben";
const HF1082 = [
  [1, "Introduced", "2025-02-17"],
  [2, "Engrossed", "2025-03-24"],
  [3, "Engrossed", "2025-03-27"],
  [4, "Engrossed", "2026-04-22"],
  [5, "Engrossed", "2026-04-28"],
  [6, "Engrossed", "2026-05-05"],
] as const;

describe("rosetta_print_document_name", () => {
  it("gives every HF1082 print its own name", () => {
    const names = HF1082.map(([sequence, type, date]) =>
      rosetta_print_document_name({
        source_bill_number: "HF1082",
        provider_sequence: sequence,
        provider_document_type: type,
        provider_date: date,
        source_bill_title: HF1082_TITLE,
      }));
    expect(new Set(names).size).toBe(6);
    expect(names[2]).toBe(
      `HF1082: print 3, Engrossed, 2025-03-27 — bill title on file: ${HF1082_TITLE}`,
    );
  });

  it("leaves LegiScan's no-date values out of the name", () => {
    expect(rosetta_print_document_name({
      source_bill_number: "HB1069",
      provider_sequence: 1,
      provider_document_type: "Introduced",
      provider_date: "1969-12-31",
      source_bill_title: "Availability of Emergency Medical Services",
    })).toBe(
      "HB1069: print 1, Introduced — bill title on file: Availability of Emergency Medical Services",
    );
    expect(print_reference_date("0000-00-00")).toBeNull();
    expect(print_reference_date("2025-03-27")).toBe("2025-03-27");
  });

  it("refuses a print without a sequence or bill number", () => {
    const base = {
      source_bill_number: "HF1082",
      provider_sequence: 1,
      provider_document_type: "Introduced",
      provider_date: null,
      source_bill_title: null,
    };
    expect(() => rosetta_print_document_name({ ...base, provider_sequence: null }))
      .toThrow("rosetta_print_document_name_sequence_invalid");
    expect(() => rosetta_print_document_name({ ...base, source_bill_number: " " }))
      .toThrow("rosetta_print_document_name_bill_number_missing");
    expect(rosetta_print_document_name(base))
      .toBe("HF1082: print 1, Introduced — bill title on file: Untitled bill");
  });
});
