import { describe, expect, it } from "vitest";
import { FIND_HELP_BY_SITUATION, FIND_HELP_PROBLEMS, category_find_help_path, find_help_path } from "../shared/find-help";
import { CHECKED_STEP_LISTS } from "./config/checked-step-lists";
import { find_checked_step_list } from "./find-help";

const records = Object.entries(CHECKED_STEP_LISTS).flatMap(([problem, lists]) => lists.map(record => ({ problem, record })));

describe("checked step lists", () => {
  it("has one list for each state, filed under its own problem", () => {
    expect(CHECKED_STEP_LISTS.elder_abuse).toHaveLength(46);
    expect(CHECKED_STEP_LISTS.wage_theft).toHaveLength(55);
    expect(new Set(records.map(({ record }) => record.id)).size).toBe(records.length);
    for (const { problem, record } of records) {
      expect(record.id).toBe(`sdw_${record.state.toLowerCase()}_${problem}`);
      expect(record.contacts[0].status).toBe("VERIFIED");
    }
  });

  it("only gives phone numbers that were read at an official source", () => {
    for (const { record } of records) {
      const checked_phones = record.contacts.filter(contact => contact.status === "VERIFIED").map(contact => contact.phone ?? "");
      for (const contact of record.contacts) if (contact.status !== "VERIFIED") expect(contact.phone).toBeNull();
      for (const phone of JSON.stringify(record.steps).match(/\d{3}-\d{3}-\d{4}/g) ?? []) {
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

  it("doesn't guess for a state or problem with no checked list", () => {
    expect(find_checked_step_list("elder_abuse", "AZ")).toEqual({ status: "not_checked" });
    expect(find_checked_step_list("wage_theft", "CO")).toEqual({ status: "not_checked" });
    expect(find_checked_step_list("housing_violation", "WA")).toEqual({ status: "not_checked" });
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
