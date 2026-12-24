import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { describe, expect, it, vi } from "vitest";
import type { ServerRefusal } from "@/lib/server-refusal";
import { WordsKeptNotice } from "./WordsKeptNotice";

const show = (reason: ServerRefusal, on_retry?: () => void) => renderToStaticMarkup(
  <Router ssrPath="/intake"><WordsKeptNotice reason={reason} return_path="/intake?situation=housing" on_retry={on_retry} /></Router>,
).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

describe("the notice when a person's words got no answer", () => {
  it.each<[ServerRefusal, string]>([
    ["sign_in", "You need to be signed in before Lighthouse can answer."],
    ["not_admitted", "your account can't use this part yet."],
    ["no_answer", "Lighthouse didn't answer just now."],
  ])("says why, that the words are kept, and where help is: %s", (reason, why) => {
    const notice = show(reason);
    expect(notice).toContain('role="alert"');
    expect(notice).toContain(why);
    expect(notice).toContain("What you wrote is still in this tab");
    expect(notice).toContain('href="/find-help"');
  });

  it("offers a sign-in only when that is what's missing, and comes back to the page", () => {
    expect(show("sign_in")).toContain('href="/login?interactive=1&redirect=%2Fintake%3Fsituation%3Dhousing"');
    for (const reason of ["not_admitted", "no_answer"] as const) expect(show(reason)).not.toContain("/login");
  });

  it("offers to try again only when nothing answered", () => {
    expect(show("no_answer", vi.fn())).toContain("Try again");
    expect(show("no_answer")).not.toContain("<button");
    expect(show("sign_in", vi.fn())).not.toContain("<button");
  });
});

describe("the two intakes", () => {
  const between = (source: string, start: string, end: string) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

  it("Intake puts the words back in the box, and doesn't show them as sent", () => {
    const send = between(readFileSync("client/src/pages/Intake.tsx", "utf8"), "const handleSend", "const handleKeyDown");
    const refused = send.slice(send.indexOf("} catch"));
    expect(refused).toContain("setMessages(messages);");
    expect(refused).toContain("setInput(text);");
    expect(refused).toContain('set_refusal(server_refusal(err) ?? "no_answer");');
  });

  it("Guided Intake goes back to the questions, and claims no finding without an answer", () => {
    const page = readFileSync("client/src/pages/GuidedIntake.tsx", "utf8");
    const detect = between(page, "const runDetection", "const handleSubmitAnswer");
    expect(detect.slice(detect.indexOf("} catch"))).toMatch(/if \(reason\) \{\s*set_refusal\(reason\);\s*setPhase\("questions"\);/);
    expect(page).toMatch(/!refusal && detectResult && \(\s*<div[^>]*>[\s\S]{0,700}I have a good understanding/);
  });
});

it("no page promises an upgrade or a reminder nothing sends", () => {
  expect(readFileSync("client/src/pages/InviteLanding.tsx", "utf8")).not.toMatch(/upgraded/i);
  expect(readFileSync("client/src/pages/MyApplications.tsx", "utf8")).toContain("Lighthouse doesn't send reminders yet.");
});
