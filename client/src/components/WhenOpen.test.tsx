import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Router } from "wouter";
import { CLOSED_PARTS } from "@shared/closed-parts";
import { WhenOpen } from "./WhenOpen";

const shown = (part: string) => renderToStaticMarkup(<Router ssrPath="/"><WhenOpen part={part}><textarea /></WhenOpen></Router>);
const source = (file: string) => readFileSync(`client/src/${file}`, "utf8");

it.each(Object.keys(CLOSED_PARTS))("shows a sentence and no form where %s is closed", part => {
  const page = shown(part);
  expect(page).not.toContain("<textarea");
  expect(page.replace(/&#x27;/g, "'")).toContain(CLOSED_PARTS[part].words);
});

it("shows a part that isn't on the list", () => expect(shown("made_up_part")).toBe("<textarea></textarea>"));

it("sends a person who came to tell their story to Intake", () => expect(shown("front_door")).toContain('href="/intake"'));

it("only links to pages that exist", () => {
  const pages = source("App.tsx");
  for (const { link } of Object.values(CLOSED_PARTS)) if (link) expect(pages).toContain(`path="${link.href}"`);
});

it.each([
  ["pages/MissionControl.tsx", "front_door", "FrontDoorPanel"],
  ["pages/MissionControl.tsx", "outside_partners", "ExtCollabPanel"],
  ["pages/MissionControl.tsx", "investigative_query", "InvestigativeQueryPanel"],
  ["pages/MissionControl.tsx", "time_travel", "TimeTravelPanel"],
  ["pages/MissionControl.tsx", "entity_transparency", "EntityTransparencyPanel"],
  ["pages/WorkbenchDashboard.tsx", "workbench_reform", "ReformPanel"],
])("%s puts %s behind its sentence, and nowhere else", (file, part, panel) => {
  const page = source(file);
  expect(page).toContain(`<WhenOpen part="${part}"><${panel} /></WhenOpen>`);
  expect(page.split(`<${panel} `)).toHaveLength(2);
});

it("says so when a share link is refused", () => {
  const page = source("pages/WorkbenchDashboard.tsx");
  expect(page).toMatch(/\{generateLink\.error && \(\s*<p role="alert"/);
  expect(page).toContain('generateLink.error.data?.code === "FORBIDDEN" ? generateLink.error.message : "No link was made. Please try again."');
});
