import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuietCrisisLine } from "./QuietCrisisLine";

const markup = renderToStaticMarkup(<QuietCrisisLine />).replaceAll("&amp;", "&");
const PAGES = ["Welcome", "Intake", "GuidedIntake", "DiscoverBenefits"];

describe("QuietCrisisLine", () => {
  it("shows 911 and 988, and starts closed", () => {
    for (const href of ["tel:911", "tel:988", "sms:988"]) expect(markup).toContain(`href="${href}"`);
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toMatch(/<ul id="[^"]+" hidden=""/);
  });

  it("keeps the domestic violence and child abuse lines one press away", () => {
    const more = markup.slice(markup.indexOf("<ul"));
    expect(more).toMatch(/Domestic violence.*href="tel:\+18007997233".*href="sms:88788\?&body=START"/);
    expect(more).toMatch(/Child abuse.*href="tel:\+18004224453"/);
  });

  it("asks nothing about how a person feels or why they came", () => {
    const words = markup.replace(/<[^>]*>/g, " ");
    expect(words).not.toMatch(/suicid|danger|hurt|feel|safe|worried|are you/i);
  });

  it("takes nothing from the page, so it can't react to what someone typed", () => {
    expect(QuietCrisisLine).toHaveLength(0);
  });

  it.each(PAGES)("sits right under the header on %s, once and always", page => {
    const source = readFileSync(resolve(process.cwd(), `client/src/pages/${page}.tsx`), "utf8");
    expect(source.match(/<QuietCrisisLine/g)).toHaveLength(1);
    expect(source).toMatch(/<\/header>\n\s+<QuietCrisisLine \/>\n/);
  });
});
