import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ search: "", library: vi.fn(), score: vi.fn(), show_scores: true }));
vi.mock("@/hooks/use_estimate_score_access", () => ({
  use_estimate_score_access: () => state.show_scores,
  ESTIMATE_SCORE_ACCESS_NOTICE: "Scores on this page are estimates. They are shown only to a signed-in admin and are not published.",
}));
vi.mock("wouter", () => ({ useSearch: () => state.search, useLocation: () => ["/contradiction-scoring", vi.fn()] }));
vi.mock("@/lib/trpc", () => ({ trpc: { enforcementIntel: {
  scoreAllContradictions: { useQuery: state.library }, scoreContradiction: { useQuery: state.score },
} } }));
vi.mock("@/components/signal-architecture/SignalArtifactContext", () => ({ SignalArtifactContext: () => <p>Selected source observations and checks</p> }));
import ContradictionScoring from "./ContradictionScoring";

beforeEach(() => {
  state.search = "";
  state.show_scores = true;
  state.library.mockReset().mockReturnValue({ data: [], isLoading: false });
  state.score.mockReset().mockReturnValue({ data: null, isLoading: false });
});

it("opens the linked detection's own evidence without requesting unrelated scores", () => {
  state.search = "?signal_domain=legal_pattern&signal_id=19df1cf7-d89b-4668-b590-5021103cf1db";
  const html = renderToStaticMarkup(<ContradictionScoring />);
  expect(html).toContain("Selected source observations and checks");
  expect(state.library.mock.lastCall?.[1]).toMatchObject({ enabled: false });
  expect(state.score.mock.lastCall?.[1]).toMatchObject({ enabled: false });
  expect(html).not.toContain("All Contradictions — Ranked by Score");
});

it("retains clearly labeled library scoring when opened without a linked detection", () => {
  const html = renderToStaticMarkup(<ContradictionScoring />);
  expect(state.library.mock.lastCall?.[1]).toMatchObject({ enabled: true });
  expect(html).toContain("baseline evidence assumptions");
  expect(html).not.toContain("Selected source observations and checks");
});

it("asks for no scores and shows none when the reader is not a signed-in admin", () => {
  state.show_scores = false;
  const html = renderToStaticMarkup(<ContradictionScoring />);
  expect(state.library.mock.lastCall?.[1]).toMatchObject({ enabled: false });
  expect(state.score.mock.lastCall?.[1]).toMatchObject({ enabled: false });
  expect(html).toContain("shown only to a signed-in admin");
  expect(html).not.toContain("Reference library scores");
  expect(html).not.toContain("Ad-Hoc Scoring");
  expect(html).not.toContain("baseline evidence assumptions");
});
