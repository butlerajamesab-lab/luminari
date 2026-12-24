import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/trpc", () => ({ trpc: {} }));
import { BlockedRecords } from "./FoiaRequestPanel";

it("says each reason once, with the records it holds back", () => {
  const reason = "Lighthouse hasn't checked Oregon's public records law yet, so no letter was written.";
  const html = renderToStaticMarkup(<BlockedRecords records={[
    { id: 1, label: "Inspection report", reason }, { id: 2, label: "Complaint file", reason },
  ]} />);
  expect(html.split("public records law yet")).toHaveLength(2);
  expect(html).toContain("Inspection report, Complaint file");
  expect(renderToStaticMarkup(<BlockedRecords records={[]} />)).toBe("");
});
