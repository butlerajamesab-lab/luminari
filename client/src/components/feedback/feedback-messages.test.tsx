import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { beforeEach, expect, it, vi } from "vitest";
import { FEEDBACK_NEEDS_SIGN_IN, WHO_READS_FEEDBACK } from "@shared/feedback";

const shown = vi.hoisted(() => ({ role: "admin", answer: {} as Record<string, unknown>, asked: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1, role: shown.role } }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: { feedback: { list: { useQuery: () => { shown.asked(); return { refetch: vi.fn(), ...shown.answer }; } }, updateStatus: { useMutation: () => ({ mutate: vi.fn() }) } } },
}));

import AdminFeedback from "@/pages/AdminFeedback";

const page = () => renderToStaticMarkup(<Router ssrPath="/admin/feedback"><AdminFeedback /></Router>).replace(/&#x27;/g, "'");
beforeEach(() => { shown.role = "admin"; shown.asked.mockReset(); });

it("shows a message with its kind, its sender and the page it came from", () => {
  shown.answer = { data: [{ id: 1, userId: 7, feedbackType: "bug_report", message: "The map is blank", status: "new", createdAt: 0, currentPage: "/civic-map", sender_name: "Made-up person", sender_email: "person@example.test" }] };
  const html = page();
  for (const words of ["The map is blank", "Bug Report", "Made-up person", "person@example.test", "Sent from /civic-map"]) expect(html).toContain(words);
});

it("tells no messages apart from messages that didn't load", () => {
  shown.answer = { data: [] };
  expect(page()).toContain("No messages yet.");
  shown.answer = { error: new Error("made-up fault") };
  expect(page()).toContain("That doesn't mean there are none.");
  expect(page()).not.toContain("No messages yet.");
  expect(page()).not.toContain("made-up fault");
});

it("asks for the messages only for an admin", () => {
  shown.role = "user";
  shown.answer = { data: [{ id: 1, message: "private words" }] };
  expect(page()).not.toContain("private words");
  expect(shown.asked).not.toHaveBeenCalled();
  const mission_control = readFileSync("client/src/pages/MissionControl.tsx", "utf8");
  expect(mission_control).toMatch(/\{user\.role === "admin" && <TabsTrigger value="messages"/);
  expect(mission_control).toMatch(/\{user\.role === "admin" && <TabsContent value="messages">[\s\S]{0,400}<FeedbackMessages \/>/);
});

it("says who reads a message before the box to type it in", () => {
  expect(WHO_READS_FEEDBACK).toBe("Only the Lighthouse team can read this.");
  const helper = readFileSync("client/src/components/LuminariHelper.tsx", "utf8");
  expect(helper.indexOf("{WHO_READS_FEEDBACK}")).toBeGreaterThan(0);
  expect(helper.indexOf("{WHO_READS_FEEDBACK}")).toBeLessThan(helper.indexOf("<textarea"));
});

it("keeps the words on screen when the sign-in ran out, and says how to go on", () => {
  expect(FEEDBACK_NEEDS_SIGN_IN).toContain("It's still in the box. Sign in from another tab, then send it again.");
  const helper = readFileSync("client/src/components/LuminariHelper.tsx", "utf8");
  expect(helper).toContain("meta: { keeps_words: true }");
  expect(helper).toContain('server_refusal(error) === "sign_in" ? FEEDBACK_NEEDS_SIGN_IN : FEEDBACK_NOT_SAVED');
  // The one place that sends a signed-out person to the sign-in page leaves this form alone.
  expect(readFileSync("client/src/main.tsx", "utf8")).toContain("if (!event.mutation.meta?.keeps_words) redirectToLoginIfUnauthorized(error);");
});
