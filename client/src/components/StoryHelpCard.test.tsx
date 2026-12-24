import { renderToStaticMarkup as render_markup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Router } from "wouter";
import { StoryHelpCard } from "./StoryHelpCard";

const nothing_known = { problem: null, state_code: null, partner_danger: false };

describe("StoryHelpCard", () => {
  it("leads to Find Help with the problem and state picked", () => {
    const markup = render_markup(
      <Router ssrPath="/intake">
        <StoryHelpCard match={{ problem: "housing_violation", state_code: "WA", partner_danger: false }} situation="other" />
      </Router>,
    );
    expect(markup).toContain('href="/find-help?problem=housing_violation&amp;state=WA&amp;situation=other"');
    expect(markup).toContain("This sounds like");
    expect(markup).toContain("See who to call in Washington");
  });

  it("says it can't tell and asks, with no link to a guess", () => {
    const markup = render_markup(<StoryHelpCard match={nothing_known} />);
    expect(markup).toContain("I can&#x27;t tell yet which of these it is.");
    expect(markup).toContain("which state or territory is it in?");
    expect(markup).not.toContain("/find-help");
  });

  it("asks only for the state when the problem is known", () => {
    const markup = render_markup(<StoryHelpCard match={{ ...nothing_known, problem: "wage_theft" }} />);
    expect(markup).toContain("Which state or territory is it in?");
    expect(markup).not.toContain("I can&#x27;t tell");
  });

  it("shows the hotline first when a partner is hurting them", () => {
    const markup = render_markup(<StoryHelpCard match={{ ...nothing_known, partner_danger: true }} />);
    expect(markup.indexOf("tel:+18007997233")).toBeLessThan(markup.indexOf("Which is closest?"));
    expect(markup).toContain("tel:+18007997233");
  });

  it("outside the intake, asks what they need without reacting to what they wrote, and promises nothing about their words", () => {
    const markup = render_markup(<Router ssrPath="/benefits"><StoryHelpCard match={{ problem: "wage_theft", state_code: "WA", partner_danger: true }} in_intake={false} /></Router>);
    expect(markup).not.toContain("tel:");
    expect(markup).not.toContain("still here");
    expect(markup).toContain('href="/find-help?problem=wage_theft&amp;state=WA"');
  });
});
