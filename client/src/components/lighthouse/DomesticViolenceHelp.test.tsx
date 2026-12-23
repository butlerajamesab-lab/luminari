import { renderToStaticMarkup as render_markup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { stations } from "@/pages/Lighthouse";
import { DomesticViolenceHelp } from "./DomesticViolenceHelp";

describe("Domestic Violence row", () => {
  it("opens the hotline panel instead of a notice", () => {
    const resources = stations.find((station) => station.id === "resources");
    const row = resources?.items.find((item) => item.label === "Domestic Violence");
    expect(row?.action).toBe("help:domestic-violence");
  });

  it("gives a call, a text and a chat, with emergency help first", () => {
    const markup = render_markup(<DomesticViolenceHelp />);
    expect(markup).toContain('href="tel:+18007997233"');
    expect(markup).toContain('href="sms:88788?&amp;body=START"');
    expect(markup).toContain('href="https://www.thehotline.org/"');
    expect(markup.indexOf('href="tel:911"')).toBeGreaterThan(-1);
    expect(markup.indexOf('href="tel:911"')).toBeLessThan(markup.indexOf('href="tel:+18007997233"'));
  });

  it("shows where and when the number was checked", () => {
    const markup = render_markup(<DomesticViolenceHelp />);
    expect(markup).toContain("Checked December 23, 2026");
  });
});
