import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Route, Router } from "wouter";
import { expect, it, vi } from "vitest";
import { INVITATION_NOT_OPENED } from "@shared/shared-link";

const asked = vi.hoisted(() => ({ answer: {} as Record<string, unknown> }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { auth: { bootstrap: { useMutation: () => ({}) } }, invites: { validate: { useQuery: () => asked.answer } } } }));

import InviteLanding from "./InviteLanding";

const page = (answer: Record<string, unknown>) => {
  asked.answer = answer;
  return renderToStaticMarkup(<Router ssrPath="/invite/made-up"><Route path="/invite/:token" component={InviteLanding} /></Router>).replace(/&#x27;/g, "'");
};

it("says when the fault is ours, and never that the invitation is bad", () => {
  const html = page({ isError: true });
  expect(html).toContain("Something went wrong on our side. Your invitation may still be good");
  expect(html).not.toContain(INVITATION_NOT_OPENED);
});

it("gives the one plain answer for an invitation that can't be used", () => {
  const html = page({ data: { valid: false, reason: INVITATION_NOT_OPENED } });
  expect(html).toContain(INVITATION_NOT_OPENED);
  expect(html).not.toContain("on our side");
});

it("keeps showing an accepted invitation as accepted when the page checks it again", () => {
  const source = readFileSync("client/src/pages/InviteLanding.tsx", "utf8");
  expect(source).toMatch(/\{redeemed \? \([\s\S]*Invite Redeemed![\s\S]*\) : !validation\?\.valid \? \(/);
});
