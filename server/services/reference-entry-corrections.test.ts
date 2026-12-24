import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { correct_reference_entry } from "./reference-entry-corrections";

describe("Washington's child abuse line", () => {
  it.each([
    ["800-363-4276", "866-363-4276"],
    ["(800) 363-4276", "(866) 363-4276"],
    ["800.363.4276", "866.363.4276"],
    ["1-800-363-4276", "1-866-363-4276"],
    ["800-END-HARM = 800-363-4276 (24/7)\ndcyf.wa.gov", "866-END-HARM = 866-363-4276 (24/7)\ndcyf.wa.gov"],
    ["866-363-4276", "866-363-4276"],
    ["800-363-42761", "800-363-42761"],
  ])("%j", (phone, shown) => {
    const entry = { jurisdiction_code: "WA", display_name: "DCYF — Child Welfare + ICWA", phone };
    expect(correct_reference_entry(entry).phone).toBe(shown);
    expect(entry.phone).toBe(phone);
  });

  it("is put right in the description too, and nothing else in the entry changes", () => {
    const entry = { state_code: "WA", name: "DCYF", phone: null, description: "Child abuse: 800-363-4276\nOffice: 360-902-8400", website: "https://dcyf.wa.gov", id: 7 };
    expect(correct_reference_entry(entry)).toEqual({ ...entry, description: "Child abuse: 866-363-4276\nOffice: 360-902-8400" });
  });

  it("leaves another state's entry alone", () => {
    const entry = { state_code: "TX", name: "Texas office", phone: "800-363-4276" };
    expect(correct_reference_entry(entry)).toBe(entry);
  });
});

it("is used only where our own agency entries are read", () => {
  const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
  for (const file of ["server/routers/agency-metrics.ts", "server/services/world-index-bounded.ts"]) expect(read(file), file).toContain("correct_reference_entry");
  for (const file of ["server/_core/trpc.ts", "server/_core/index.ts", "server/core/index.ts", "server/document-export-service.ts"]) expect(read(file), file).not.toContain("reference-entry-corrections");
});
