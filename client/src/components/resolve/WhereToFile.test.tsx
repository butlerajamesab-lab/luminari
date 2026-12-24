import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { claim_find_help_path, deadline_not_checked, national_offices } from "../../../../server/resolution-office-scope";

vi.mock("@/lib/trpc", () => ({ trpc: {} }));
import { WhereToFile } from "./WhereToFile";

const page = (state: string, agencies: any[] = []) => renderToStaticMarkup(
  <Router ssrPath="/resolve">
    <WhereToFile
      answer={{
        agencies,
        national_offices: national_offices("wage_theft"),
        find_help_path: claim_find_help_path("wage_theft", deadline_not_checked(state).jurisdiction_code),
        deadline_assessment: deadline_not_checked(state),
      }}
      on_jurisdiction_change={() => {}}
    />
  </Router>,
);

describe("Where to file", () => {
  it("says the time limit isn't checked, shows none, and opens Find Help for this problem and state", () => {
    const markup = page("Washington");
    expect(markup).toContain("We haven&#x27;t checked the time limit for this yet");
    expect(markup).toContain('href="/find-help?problem=wage_theft&amp;state=WA"');
    expect(markup).not.toMatch(/\d+ (?:days|years|months)/);
  });

  it("still gives a national office to call when the state has none stored", () => {
    const markup = page("WA");
    expect(markup).toContain("We don&#x27;t have Washington&#x27;s offices for this on this page yet");
    expect(markup).toContain('href="tel:+18664879243"');
    expect(markup).toContain('href="tel:211"');
  });

  it("marks a stored state office as not checked", () => {
    const markup = page("SC", [{ id: 53, name: "SC Dept of Labor", handles: "SCPWA wage claims", site: "https://llr.sc.gov" }]);
    expect(markup).toContain("Offices in South Carolina");
    expect(markup).toContain("We haven&#x27;t checked these yet");
    expect(markup).toContain('href="https://llr.sc.gov"');
  });

  it("asks for the state when it doesn't know it", () => {
    expect(page("")).toContain("Choose your state to see its offices.");
  });
});
