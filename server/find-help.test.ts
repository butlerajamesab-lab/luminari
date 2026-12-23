import { describe, expect, it } from "vitest";
import { FIND_HELP_BY_SITUATION, FIND_HELP_PROBLEMS, category_find_help_path, find_help_path } from "../shared/find-help";
import { CHECKED_STEP_LISTS } from "./config/checked-step-lists";
import { find_checked_step_list } from "./find-help";

const records = Object.entries(CHECKED_STEP_LISTS).flatMap(([problem, lists]) => lists.map(record => ({ problem, record })));

describe("checked step lists", () => {
  it("has one list for each state, filed under its own problem", () => {
    expect(CHECKED_STEP_LISTS.elder_abuse).toHaveLength(46);
    expect(CHECKED_STEP_LISTS.wage_theft).toHaveLength(56);
    expect(CHECKED_STEP_LISTS.housing_violation).toHaveLength(52);
    expect(new Set(records.map(({ problem, record }) => `${problem} ${record.state}`)).size).toBe(records.length);
    for (const { problem, record } of records) {
      expect(record.problem).toBe(problem);
      if (record.id) expect(record.id).toBe(`sdw_${record.state.toLowerCase()}_${problem}`);
      expect(record.contacts[0].status).toBe("VERIFIED");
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

  it("tells people outside Washington to ask for their last day, not to count it", () => {
    for (const record of CHECKED_STEP_LISTS.housing_violation ?? []) {
      if (record.state === "WA") continue;
      expect(record.steps[1].action_required, record.state).toContain("do not guess how to count them");
      expect(record.deadline.state_limit, record.state).toBe("NOT VERIFIED");
    }
  });

  it("says who the main office helps when it isn't the whole state", () => {
    expect(find_checked_step_list("housing_violation", "ME")).toMatchObject({ list: { office: { name: "Legal Services for Maine Elders (older adults)" } } });
    expect(find_checked_step_list("housing_violation", "NV")).toMatchObject({ list: { office: { name: "Legal Aid Center of Southern Nevada (southern Nevada)" } } });
  });

  it("drops the rent lottery date once it has passed and keeps the rest", () => {
    const pierce_county = (today: string) => JSON.stringify(find_checked_step_list("housing_violation", "WA", today));
    expect(pierce_county("2027-01-10")).toContain("closes January 10, 2027");
    expect(pierce_county("2027-01-11")).not.toContain("January 10, 2027");
    expect(pierce_county("2027-01-11")).toContain("applicants by lottery each month. You need");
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
