import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { describe, expect, it, vi } from "vitest";
import type { NoAnswerReason } from "@/lib/server-refusal";
import { WordsKeptNotice } from "./WordsKeptNotice";

const show = (reason: NoAnswerReason, on_retry?: () => void) => renderToStaticMarkup(
  <Router ssrPath="/intake?situation=housing"><WordsKeptNotice reason={reason} on_retry={on_retry} /></Router>,
).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

describe("the notice when a person's words got no answer", () => {
  it.each<[NoAnswerReason, string]>([
    ["sign_in", "You need to be signed in before Lighthouse can answer."],
    ["not_admitted", "your account can't use this part yet."],
    ["no_answer", "Lighthouse didn't answer just now."],
    ["own_error", "Lighthouse ran into a problem and couldn't use what you sent."],
    ["conversation_full", "This conversation is full, so your last message wasn't sent."],
  ])("says why, that the words are kept, and where help is: %s", (reason, why) => {
    const notice = show(reason);
    expect(notice).toContain('role="alert"');
    expect(notice).toContain(why);
    expect(notice).toContain("What you wrote is still in this tab");
    expect(notice).toContain('href="/find-help"');
  });

  it("offers a sign-in only when that is what's missing, and comes back to the page", () => {
    expect(show("sign_in")).toContain('href="/login?interactive=1&redirect=%2Fintake%3Fsituation%3Dhousing"');
    for (const reason of ["not_admitted", "no_answer", "own_error", "conversation_full"] as const) expect(show(reason)).not.toContain("/login");
  });

  it("offers to try again only when trying again can work", () => {
    for (const reason of ["no_answer", "own_error"] as const) expect(show(reason, vi.fn())).toContain("Try again");
    expect(show("no_answer")).not.toContain("<button");
    for (const reason of ["sign_in", "conversation_full"] as const) expect(show(reason, vi.fn())).not.toContain("<button");
  });
});

describe("the two intakes", () => {
  const between = (source: string, start: string, end: string) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  const intake = readFileSync("client/src/pages/Intake.tsx", "utf8");
  const guided = readFileSync("client/src/pages/GuidedIntake.tsx", "utf8");

  it("hand the notice nothing a person typed: it takes a reason and a retry, and reads the address itself", () => {
    for (const page of [intake, guided]) {
      const [notice, ...others] = page.match(/<WordsKeptNotice[\s\S]*?\/>/g) ?? [];
      expect(others).toEqual([]);
      expect((notice.match(/^\s*(\w+)=|\s(\w+)=\{/gm) ?? []).map(name => name.replace(/[\s={]/g, "")).filter(name => !["key", "reason", "on_retry"].includes(name))).toEqual([]);
    }
  });

  it("Intake puts the words back in the box, and doesn't show them as sent", () => {
    const send = between(intake, "const handleSend", "const handleKeyDown");
    const refused = send.slice(send.indexOf("} catch"));
    expect(refused).toContain("setMessages(messages);");
    expect(refused).toContain("setInput(text);");
    expect(refused).toContain('set_refusal(server_refusal(err) ?? "own_error");');
  });

  it("Intake says the conversation is full before it empties the box", () => {
    const send = between(intake, "const handleSend", "const handleKeyDown");
    expect(send.indexOf("said.length > INTAKE_STATEMENT_LIMIT")).toBeGreaterThan(0);
    expect(send.indexOf('set_refusal("conversation_full")')).toBeLessThan(send.indexOf('setInput("")'));
    expect(send).toContain("messages: said.map(");
  });

  it("Guided Intake goes back to the questions, and claims no finding without an answer", () => {
    const detect = between(guided, "const runDetection", "const handleSubmitAnswer");
    const failed = detect.slice(detect.indexOf("} catch"));
    expect(failed).toContain('set_refusal(server_refusal(error) ?? "own_error");');
    expect(failed).toContain("setDetectResult(null);");
    expect(failed).toContain('setPhase("questions");');
    expect(guided).toMatch(/!refusal && detectResult && \(\s*<div[^>]*>[\s\S]{0,700}I have a good understanding/);
    expect(guided).toContain('restoredDraft?.detectResult ? restoredDraft.phase : "questions"');
  });

  it("Guided Intake lets only the latest request change the page", () => {
    for (const ask of [between(guided, "const runDetection", "const handleSubmitAnswer"), between(guided, "const handleSmartDetect", "const handleSelectPipeline")]) {
      expect(ask).toContain("const ask = ++latest_ask.current;");
      const [asked, failed] = ask.split("} catch");
      for (const reply of [asked.slice(asked.indexOf("mutateAsync")), failed]) {
        expect(reply.indexOf("if (ask !== latest_ask.current) return;")).toBeGreaterThan(-1);
        expect(reply.indexOf("if (ask !== latest_ask.current) return;")).toBeLessThan(reply.search(/setDetectResult|set_refusal/));
      }
    }
  });

  it.each([["making a case", intake, "const handleCreateCase", "const handleSaveContext"], ["adding context", intake, "const handleSaveContext", "const toggleSpeech"], ["making a guided case", guided, "const handleCreateCase", "const handleContinueToConversation"]])(
    "show the notice when %s is refused", (_name, page, start, end) => {
      expect(between(page, start, end)).toMatch(/const reason = server_refusal\(err(?:or)?\);\s*if \(reason\) set_refusal\(reason\);/);
    });
});

it("no page promises an upgrade or a reminder nothing sends", () => {
  expect(readFileSync("client/src/pages/InviteLanding.tsx", "utf8")).not.toMatch(/upgraded/i);
  expect(readFileSync("client/src/pages/MyApplications.tsx", "utf8")).toContain("Lighthouse doesn't send reminders yet.");
});
