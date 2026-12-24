import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const answer = vi.hoisted(() => ({ state: {} as object, list: {} as object }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    canonicalCore: {
      currentState: { useQuery: () => answer.state },
      graphNodes: { useQuery: () => answer.list },
      graphEdges: { useQuery: () => answer.list },
      unresolvedRelationships: { useQuery: () => answer.list },
    },
  },
}));
import { CanonicalSpineDashboard } from "./CanonicalSpineDashboard";

const page = () => renderToStaticMarkup(<CanonicalSpineDashboard />);
beforeEach(() => {
  answer.state = { isError: true, isFetched: true };
  answer.list = { isError: true, isFetched: true };
});

it("says a count is unknown when it wasn't read, and never shows it as 0", () => {
  const html = page();
  expect(html).toContain("Unknown");
  expect(html).not.toMatch(/>0</);
});

it("doesn't say a list is empty when it wasn't read", () => {
  const html = page();
  expect(html.match(/couldn&#x27;t be read just now/g)).toHaveLength(3);
  expect(html).not.toContain("No unresolved source-declared relationships");
  expect(html).not.toContain("returned.");
});

it("shows a real zero and a real count", () => {
  answer.state = { data: { source_artifacts: 0, candidate_records: 1234, signal_domains: {} } };
  answer.list = { data: [] };
  const html = page();
  expect(html).toMatch(/>0</);
  expect(html).toContain("1,234");
  expect(html).toContain("No unresolved source-declared relationships");
});
