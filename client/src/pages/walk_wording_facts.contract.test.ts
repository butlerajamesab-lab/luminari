import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (relative_path: string) =>
  readFileSync(fileURLToPath(new URL(relative_path, import.meta.url)), "utf8");

const civil_gideon_page = read("./CivilGideon.tsx");
const civil_gideon_server = read("../../../server/civil-gideon.ts");
const tribe_card = read("./RecognitionAtlasTribe.tsx");
const sovereign_control = read("./SovereignControl.tsx");

describe("Civil Gideon timeline matches the court record (live walk Dec 7)", () => {
  it("dates Upsolve v. James by its real rulings, not a 2024 ruling", () => {
    for (const source of [civil_gideon_page, civil_gideon_server]) {
      expect(source).not.toMatch(/S\.D\.N\.Y\. 2024/);
      expect(source).not.toMatch(/UPL monopoly begins to crack/i);
      expect(source).toContain("No. 22-1345 (2d Cir.");
    }
    expect(civil_gideon_page).toContain('citation: "No. 22-cv-627 (S.D.N.Y. May 24, 2022)"');
    expect(civil_gideon_server).toContain('outcome_for_rtc: "mixed"');
  });

  it("dates the Utah sandbox and the San Francisco right to counsel correctly", () => {
    expect(civil_gideon_page).toMatch(/year: "2020", event: "Utah Regulatory Sandbox"/);
    expect(civil_gideon_page).toMatch(/year: "2018", event: "San Francisco Right to Counsel"/);
    expect(civil_gideon_page).not.toContain("Chapter 120");
  });
});

describe("Recognition Atlas tribal card publication gate (live walk Dec 7)", () => {
  it("says approval is required, not that the tribe approved", () => {
    expect(tribe_card).not.toContain('"Tribe approved"');
    expect(tribe_card).toContain('["Publication gate", "Requires tribal council approval"]');
  });
});

describe("Sunam description on Sovereign Control (Alexander's call, Dec 19)", () => {
  it("describes Sunam as acting only on an admin's instruction, with every run logged", () => {
    expect(sovereign_control).not.toContain("No proposals. No approval.");
    expect(sovereign_control).toContain(
      "Acts only on an admin's typed instruction, right away. Every run is written to the admin change log.",
    );
  });
});
