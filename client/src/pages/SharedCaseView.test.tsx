import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const answer = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/trpc", () => ({ trpc: { share: { access: { useQuery: () => answer.current } } } }));
vi.mock("wouter", () => ({ useParams: () => ({ token: "made-up" }) }));

import SharedCaseView from "./SharedCaseView";

beforeEach(() => { answer.current = {}; });

it("shows the same page whatever stopped the link", () => {
  const pages = ["Share link has expired", "revoked", "not found", "UNAUTHORIZED", "fetch failed"].map((message) => {
    answer.current = { error: new Error(message), isLoading: false };
    return renderToStaticMarkup(<SharedCaseView />);
  });
  expect(new Set(pages).size).toBe(1);
  expect(pages[0]).toContain("ask the person who sent it for a new one");
  expect(pages[0]).not.toMatch(/expired|revoked|valid/i);
});
