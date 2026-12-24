import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/trpc", () => ({ trpc: {} }));
import { BlockedRecords, OfficeNameNeeded } from "./FoiaRequestPanel";
import { AgencyCard } from "./MissingRecords";

it("says each reason once, with the records it holds back", () => {
  const reason = "Lighthouse hasn't checked Oregon's public records law yet, so no letter was written.";
  const html = renderToStaticMarkup(<BlockedRecords records={[
    { id: 1, label: "Inspection report", reason }, { id: 2, label: "Complaint file", reason },
  ]} />);
  expect(html.split("public records law yet")).toHaveLength(2);
  expect(html).toContain("Inspection report, Complaint file");
  expect(renderToStaticMarkup(<BlockedRecords records={[]} />)).toBe("");
});

it("tells the person to add the office's own name", () => {
  expect(renderToStaticMarkup(<OfficeNameNeeded />)).toContain("add the office&#x27;s own name and address");
});

it("shows a named office with its checked law, and no law when it isn't checked", () => {
  const office = { agency_name: "A federal agency", agency_component: null, portal_url: null, email: null, mailing_address: null };
  const law = { law_name: "Freedom of Information Act", citation: "5 U.S.C. § 552", response_days: 20, response_days_unit: "business_days" };
  expect(renderToStaticMarkup(<AgencyCard agency={{ ...office, law }} />)).toContain("20 business days to answer");
  expect(renderToStaticMarkup(<AgencyCard agency={{ ...office, law: null }} />)).not.toContain("to answer");
});
