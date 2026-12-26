import { describe, expect, it } from "vitest";
import { FIND_HELP_BY_SITUATION, FIND_HELP_PROBLEMS, category_find_help_path, find_help_path } from "../shared/find-help";
import { CHECKED_STEP_LISTS } from "./config/checked-step-lists";
import { current_steps, find_checked_step_list } from "./find-help";

const records = Object.entries(CHECKED_STEP_LISTS).flatMap(([problem, lists]) => lists.map(record => ({ problem, record })));

describe("checked step lists", () => {
  it("has one list for each state, filed under its own problem", () => {
    expect(CHECKED_STEP_LISTS.elder_abuse).toHaveLength(46);
    expect(CHECKED_STEP_LISTS.wage_theft).toHaveLength(56);
    expect(CHECKED_STEP_LISTS.housing_violation).toHaveLength(52);
    expect(CHECKED_STEP_LISTS.benefits_denial).toHaveLength(52);
    expect(CHECKED_STEP_LISTS.employment_discrimination).toHaveLength(52);
    expect(CHECKED_STEP_LISTS.insurance_denial).toHaveLength(51);
    expect(new Set(records.map(({ problem, record }) => `${problem} ${record.state}`)).size).toBe(records.length);
    for (const { problem, record } of records) {
      expect(record.problem).toBe(problem);
      if (record.id) expect(record.id).toBe(`sdw_${record.state.toLowerCase()}_${problem}`);
    }
  });

  it("only gives phone numbers that were read at an official source", () => {
    for (const { record } of records) {
      const local = record.local ?? [];
      const contacts = [...record.contacts, ...local.flatMap(place => place.contacts)];
      const checked_phones = contacts.filter(contact => contact.status === "VERIFIED").map(contact => contact.phone ?? "");
      for (const contact of contacts) if (contact.status !== "VERIFIED") expect(contact.phone).toBeNull();
      for (const phone of JSON.stringify([record.steps, local.map(place => place.steps)]).match(/\d{3}-\d{3}-\d{4}/g) ?? []) {
        expect(checked_phones.some(checked => checked.includes(phone)), `${record.id} ${phone}`).toBe(true);
      }
    }
  });

  it("gives Washington the right adult abuse line", () => {
    const result = JSON.stringify(find_checked_step_list("elder_abuse", "WA"));
    expect(result).toContain("877-734-6277");
    expect(result).not.toContain("866-363-4276");
  });

  it("says when a state's own time limit is not confirmed", () => {
    expect(find_checked_step_list("wage_theft", "WA")).toMatchObject({ list: { deadline: { note: expect.stringContaining("haven't confirmed") } } });
    expect(find_checked_step_list("wage_theft", "TX")).toMatchObject({ list: { deadline: { text: expect.stringContaining("180 days"), note: null } } });
  });

  it("gives a Tacoma tenant the statewide eviction line, then city and county help", () => {
    const result = find_checked_step_list("housing_violation", "WA", "2026-12-23");
    expect(result).toMatchObject({ list: { office: { phone: "855-657-8387" } } });
    const text = JSON.stringify(result);
    expect(text).toContain("a 14-day notice you got on December 23 ends on January 6");
    expect(result.status === "checked" && result.list.local.map(place => place.place)).toEqual(["Pierce County", "Tacoma", "King County"]);
    expect(text).toContain("If that day is a Saturday, Sunday or holiday");
    expect(text).toContain("253-572-5134");
    expect(text).not.toContain("206-");
    expect(text).toContain("Your landlord's lawyer, and the court clerk if there is a case number");
  });

  it("gives the state's notice time for unpaid rent only with its law, and otherwise says to ask", () => {
    const asks = [];
    for (const { state, steps, deadline } of CHECKED_STEP_LISTS.housing_violation ?? []) {
      if (state === "WA") continue;
      expect(steps[1].action_required, state).toContain("What is my last day?");
      if (deadline.state_limit === "NOT VERIFIED") {
        expect(steps[1].action_required, state).toContain("do not guess how to count them");
        asks.push(state);
        continue;
      }
      const result = find_checked_step_list("housing_violation", state);
      if (result.status !== "checked") throw new Error(state);
      const [, rule, law] = /^(.+\.) \((.+)\)$/.exec(result.list.deadline.note ?? "") ?? [];
      expect(steps[1].action_required, state).toContain(rule);
      expect(law, state).toMatch(/\d/);
      expect(result.list.confirmed.time_limit, state).toBe(true);
    }
    // D.C.'s law gives two numbers, so its list keeps the wording that says to ask.
    expect(asks).toEqual(["AL", "AR", "DC", "KY", "MO", "NC", "NJ", "NM", "PR", "TN"]);
  });

  it("says who the main office helps when it isn't the whole state", () => {
    expect(find_checked_step_list("housing_violation", "NV")).toMatchObject({ list: { office: { name: "Legal Aid Center of Southern Nevada (southern Nevada)" } } });
  });

  it("says the first office is closed until the day it opens again", () => {
    const office = (state: string, today: string) => find_checked_step_list("housing_violation", state, today);
    expect(office("ME", "2027-01-03")).toMatchObject({ list: { office: { name: "Pine Tree Legal Assistance (closed until January 4, 2027)", phone: "207-942-8322" } } });
    expect(office("MT", "2027-01-03")).toMatchObject({ list: { office: { name: "Montana Legal Services Association HelpLine (closed until January 4, 2027)" } } });
    expect(office("MT", "2027-01-04")).toMatchObject({ list: { office: { name: "Montana Legal Services Association HelpLine" } } });
    expect(JSON.stringify(office("MT", "2027-01-03"))).toContain("The Montana HelpLine is closed until January 4, 2027.");
    expect(JSON.stringify(office("MT", "2027-01-04"))).not.toContain("closed until");
  });

  it("drops the rent lottery date once it has passed and keeps the rest", () => {
    const pierce_county = (today: string) => JSON.stringify(find_checked_step_list("housing_violation", "WA", today));
    expect(pierce_county("2027-01-10")).toContain("closes January 10, 2027");
    expect(pierce_county("2027-01-11")).not.toContain("January 10, 2027");
    expect(pierce_county("2027-01-11")).toContain("applicants by lottery each month. You need");
  });

  it("drops Maine's legal aid closure once it has passed", () => {
    const maine = (today: string) => JSON.stringify(find_checked_step_list("housing_violation", "ME", today));
    expect(maine("2027-01-04")).toContain("closed to new cases until noon on January 4, 2027");
    expect(maine("2027-01-05")).not.toContain("January 4, 2027");
    expect(maine("2027-01-05")).toContain("https://www.ptla.org/eviction");
    for (const state of ["ME", "MT"]) {
      const record = CHECKED_STEP_LISTS.housing_violation!.find(item => item.state === state)!;
      expect(JSON.stringify(current_steps(record, "2027-01-03"))).toContain("January 4, 2027");
      expect(JSON.stringify(current_steps(record, "2027-01-05"))).not.toContain("January 4, 2027");
    }
  });

  it("puts Washington's shorter state job discrimination limit before the federal one", () => {
    const result = find_checked_step_list("employment_discrimination", "WA");
    if (result.status !== "checked") throw new Error("WA");
    const { deadline, office, steps } = result.list;
    expect(office).toMatchObject({ name: "Washington State Human Rights Commission", phone: "800-233-3247" });
    expect(deadline.text).toMatch(/^Washington State Human Rights Commission: 6 months .*12 months .*pregnancy.*EEOC: 300 days/);
    expect(steps.map(step => step.step_number)).toEqual([1, 2, 3, 4, 5]);
    expect(steps[1]).toMatchObject({ deadline: expect.stringContaining("6 months"), contact: expect.stringContaining("Human Rights Commission") });
    expect(steps[2]).toMatchObject({ deadline: expect.stringContaining("300 days"), contact: expect.stringContaining("EEOC") });
  });

  it("gives Connecticut's 300 days and its phone, and warns that a first contact isn't a filing", () => {
    const result = find_checked_step_list("employment_discrimination", "CT");
    if (result.status !== "checked") throw new Error("CT");
    const { deadline, confirmed, not_confirmed, steps } = result.list;
    expect(confirmed).toMatchObject({ time_limit: true, offices: expect.arrayContaining([expect.objectContaining({ phone: "860-541-3400" })]) });
    expect(deadline.text).toContain("Connecticut Commission on Human Rights and Opportunities: 300 days");
    expect(steps[1]).toMatchObject({ deadline: expect.stringContaining("180 days"), contact: expect.stringContaining("EEOC") });
    expect(steps[2]).toMatchObject({ deadline: expect.stringContaining("300 days"), contact: expect.stringContaining("860-541-3400") });
    expect(JSON.stringify(steps[2])).toContain("does not count as filing");
    expect(not_confirmed).toContain("Whether a complaint about a criminal record has a shorter state limit");
  });

  it("names what is missing for a state and never leaves an unconfirmed phone unsaid", () => {
    const facts = (problem: "benefits_denial" | "employment_discrimination" | "insurance_denial" | "wage_theft", state: string) => {
      const result = find_checked_step_list(problem, state);
      if (result.status !== "checked") throw new Error(`${problem} ${state}`);
      return result.list;
    };
    expect(facts("employment_discrimination", "WA").confirmed).toMatchObject({ time_limit: true, offices: expect.arrayContaining([expect.objectContaining({ phone: "800-233-3247" })]) });
    expect(facts("employment_discrimination", "AL")).toMatchObject({
      confirmed: { offices: expect.arrayContaining([expect.objectContaining({ phone: "866-456-4995" })]), time_limit: false },
      not_confirmed: expect.arrayContaining(["The state civil rights agency phone number", "The state time limit"]),
    });
    expect(JSON.stringify(facts("benefits_denial", "WA"))).toContain("877-501-2233");
    expect(facts("benefits_denial", "WA").not_confirmed).not.toContain("The SNAP office phone number");
    expect(JSON.stringify(facts("benefits_denial", "PR").steps)).not.toContain("90 days");
    expect(facts("benefits_denial", "PR").not_confirmed).toContain("Puerto Rico food program (PAN) hearing time limit");
    expect(facts("insurance_denial", "NJ")).toMatchObject({ office: { phone: "800-446-7467" }, not_confirmed: ["State review times and any longer state time limits"] });
    expect(facts("wage_theft", "OR").not_confirmed).toContain("The state time limit to file");
    for (const { problem, record } of records) {
      if (record.deadline.state_limit !== "NOT VERIFIED" && record.contacts.every(contact => contact.status === "VERIFIED")) continue;
      expect(facts(problem as "wage_theft", record.state).not_confirmed.length, `${problem} ${record.state}`).toBeGreaterThan(0);
    }
  });

  it("doesn't guess for a state or problem with no checked list", () => {
    expect(find_checked_step_list("elder_abuse", "AZ")).toEqual({ status: "not_checked" });
    expect(find_checked_step_list("housing_violation", "GU")).toEqual({ status: "not_checked" });
  });
});

describe("find help links", () => {
  it("sends each matching help link to its own problem and leaves the rest alone", () => {
    expect(Object.keys(FIND_HELP_BY_SITUATION)).toHaveLength(12);
    expect(find_help_path("snap_denial")).toBe("/find-help?problem=benefits_denial&situation=snap_denial");
    expect(find_help_path("zoning_dispute")).toBeNull();
    expect(category_find_help_path("housing")).toBe("/find-help?problem=housing_violation");
    expect(category_find_help_path("insurance")).toBe("/find-help");
    expect(category_find_help_path("tribal")).toBe("/find-help");
  });

  it("gives every problem a contact a person can use, with a source", () => {
    for (const problem of FIND_HELP_PROBLEMS) {
      expect(problem.contacts.length).toBeGreaterThan(0);
      for (const contact of problem.contacts) {
        expect(contact.phone ?? contact.link).toBeTruthy();
        expect(contact.source.url).toMatch(/^https:\/\//);
      }
    }
  });
});
