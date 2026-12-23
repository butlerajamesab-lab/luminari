import { renderToStaticMarkup as render_markup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ query: {} as Record<string, unknown>, is_signed_in: false }));

vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: state.is_signed_in }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: { lighthouse: { posts: { list: { useQuery: () => state.query } } } },
}));

import { CommunityBoardPreview, OpenBoardPreview } from "./CommunityBoardPreview";
import { WorkflowWithoutSteps } from "./WorkflowWithoutSteps";

describe("CommunityBoardPreview", () => {
  beforeEach(() => {
    state.query = {};
    state.is_signed_in = false;
  });

  it("says the board isn't open, whoever is looking", () => {
    state.query = { isError: true };
    expect(render_markup(<CommunityBoardPreview />)).toContain("isn&#x27;t open yet");
  });

  it("says there are no posts when the board is empty", () => {
    state.query = { data: [] };
    expect(render_markup(<OpenBoardPreview />)).toContain("No posts yet.");
  });

  it("asks a signed-out visitor to sign in when the board is refused", () => {
    state.query = { isError: true };
    expect(render_markup(<OpenBoardPreview />)).toContain("Sign in to see the Community Board.");
  });

  it("does not tell a signed-in person to sign in when the board fails", () => {
    state.query = { isError: true };
    state.is_signed_in = true;
    expect(render_markup(<OpenBoardPreview />)).not.toContain("Sign in");
  });
});

describe("WorkflowWithoutSteps", () => {
  it("gives the hotline for a domestic violence workflow only", () => {
    expect(render_markup(<WorkflowWithoutSteps domain="domestic_violence" />)).toContain("tel:+18007997233");
    expect(render_markup(<WorkflowWithoutSteps domain="employment" />)).not.toContain("tel:");
  });
});
