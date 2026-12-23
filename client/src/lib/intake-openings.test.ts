import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP_LINKS, intake_opening } from "./intake-openings";

const welcome = readFileSync("client/src/pages/Welcome.tsx", "utf8");
const welcome_links = [...welcome.matchAll(/^ {8}id: "([a-z0-9_]+)",\n(?:.*\n)*? {8}title: "(.*?)",/gm)]
  .map(([, id, title]) => ({ id, title }));

describe("intake openings", () => {
  it("covers every help link on the Welcome page under its own title", () => {
    expect(welcome_links.length).toBeGreaterThan(100);
    expect(Object.entries(HELP_LINKS).map(([id, link]) => ({ id, title: link.title }))).toEqual(welcome_links);
  });

  it("never opens a help link on the general page", () => {
    const general = intake_opening("no such link");
    expect(general.label).toBe("General");
    for (const { id, title } of welcome_links) {
      if (id === "other") continue;
      expect(intake_opening(id).opener, id).not.toBe(general.opener);
      expect(intake_opening(id).label, id).toBe(title);
    }
  });

  it("uses the tailored opening where one fits, and keeps the older names working", () => {
    expect(intake_opening("ssdi_denial").opener).toBe(intake_opening("disability").opener);
    expect(intake_opening("icwa_compliance").opener).toBe(intake_opening("icwa").opener);
    expect(intake_opening("zoning_dispute").opener).toContain("You chose Zoning Dispute.");
    expect(intake_opening("toString").label).toBe("General");
  });
});
