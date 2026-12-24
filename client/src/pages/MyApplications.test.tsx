import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Router } from "wouter";

vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock("@/contexts/CaseContext", () => ({ useCase: () => ({ cases: [{ id: 7, name: "Made-up case" }] }) }));
const answers: Record<string, unknown> = {
  list: [{ id: 3, userId: 1, caseId: 7, benefitName: "Basic Food", benefitId: "snap", status: "not_started" }],
  // The shape getBenefitApplicationSummary sends: one count for each status that has any.
  summary: { not_started: 2, waiting: 1, approved: 3, denied: 1 },
  upcomingDeadlines: [],
};
vi.mock("@/lib/trpc", () => ({ trpc: { benefitApps: new Proxy({}, { get: (_group, name: string) => ({
  useQuery: () => ({ data: answers[name], isLoading: false, refetch() {} }),
  useMutation: () => ({ mutate() {}, isPending: false }),
}) }) } }));

import MyApplications from "./MyApplications";

it("counts the applications the server counted, and names the case", () => {
  const text = renderToStaticMarkup(<Router ssrPath="/my-applications"><MyApplications /></Router>).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(text).toMatch(/\b7 Total/);
  expect(text).toMatch(/\b3 (Active|In Progress)/);
  expect(text).toMatch(/\b3 Approved/);
  expect(text).toMatch(/\b1 Denied/);
  expect(text).toContain("Case: Made-up case");
});
