import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Router } from "wouter";
import { CLOSED_PARTS } from "@shared/closed-parts";
import { case_opened_by_address } from "@/lib/open-case";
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

it.each([
  ["strategy", "StrategyReviewPanel"],
  ["escalation", "EscalationPanel"],
  ["remedy", "RemedyGeneratorPanel"],
  ["memory", "MemoryPanel"],
  ["attorney", "AttorneyMatchPanel"],
  ["patterns", "CasePatternBridgePanel"],
])("the Workbench puts %s behind its sentence, and nowhere else", (part, panel) => {
  const page = source("pages/WorkbenchDashboard.tsx");
  expect(page).toContain(`<WhenOpen part="workbench_${part}"><${panel} caseId={caseId} /></WhenOpen>`);
  expect(page.split(`<${panel} `)).toHaveLength(2);
});

it("links to Exports only when Exports would open the same case", () => {
  const share = (with_link: boolean) => renderToStaticMarkup(<Router ssrPath="/"><WhenOpen part="workbench_share" with_link={with_link}>{null}</WhenOpen></Router>);
  expect(share(true)).toContain('href="/exports"');
  expect(share(false)).not.toContain("href");
  expect(source("pages/WorkbenchDashboard.tsx")).toContain('<WhenOpen part="workbench_share" with_link={currentCaseId === caseId}><CaseLinkPanel caseId={caseId} /></WhenOpen>');
});

it("picks the case the Workbench's address names, when it is the person's own", () => {
  const own_cases = [{ id: 33 }, { id: 31 }];
  expect(case_opened_by_address(33, 31, own_cases)).toBe(33);
  expect(case_opened_by_address(33, null, own_cases)).toBe(33);
  expect(case_opened_by_address(33, 33, own_cases)).toBeNull();
  expect(case_opened_by_address(40, 31, own_cases)).toBeNull();
  expect(case_opened_by_address(33, 31, undefined)).toBeNull();
  expect(case_opened_by_address(Number.NaN, 31, own_cases)).toBeNull();
});

it("picks the addressed case again if the first case in the list was picked at the same moment", () => {
  expect(source("pages/WorkbenchDashboard.tsx")).toContain("if (case_to_pick) setCurrentCaseId(case_to_pick);\n  }, [case_to_pick, currentCaseId]);");
});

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
  ["pages/WorkbenchDashboard.tsx", "workbench_policy", "PolicyChangePanel"],
])("%s puts %s behind its sentence, and nowhere else", (file, part, panel) => {
  const page = source(file);
  expect(page).toContain(`<WhenOpen part="${part}"><${panel} /></WhenOpen>`);
  expect(page.split(`<${panel} `)).toHaveLength(2);
});

it("lets the Workbench's tab bar scroll by itself, so a sentence stays on a phone's screen", () => {
  const bar = source("pages/WorkbenchDashboard.tsx").split("Tab Navigation")[1].slice(0, 200);
  expect(bar).toContain('overflowX: "auto"');
});

it("says so when a share link is refused", () => {
  const page = source("pages/WorkbenchDashboard.tsx");
  expect(page).toMatch(/\{generateLink\.error && \(\s*<p role="alert"/);
  expect(page).toContain('generateLink.error.data?.code === "FORBIDDEN" ? generateLink.error.message : "No link was made. Please try again."');
});
