import { describe, expect, it } from "vitest";
import { days_until, find_act_by_date, is_calendar_date } from "./act-by-date";

const today = "2026-12-23";

describe("the date a person says they have to act by", () => {
  it.each([
    ["The 14 days run out on December 29.", "2026-12-29"],
    ["My court date is January 5", "2027-01-05"],
    ["I have until 1/4/2027 to answer.", "2027-01-04"],
    ["On December 15 the manager taped a notice to my door that says I have 14 days to pay.", null],
    ["Rent was due on December 1.", null],
    ["The hearing is January 5. I must respond by January 2.", null],
    ["I must pay by January 5 or move out by January 10. My hearing is January 15.", null],
    ["Rent was due on December 1. The 14 days run out on December 29.", "2026-12-29"],
    ["I have to be out by December 30", "2026-12-30"],
    ["I have to respond by January 4", "2027-01-04"],
    ["I need to be gone before Jan 2", "2027-01-02"],
    ["My last day is February 30.", null],
    ["I may be late.", null],
  ])("%s", (story, date) => expect(find_act_by_date(story, today)).toBe(date));

  it("counts calendar days and refuses days that don't exist", () => {
    expect(days_until("2026-12-29", today)).toBe(6);
    expect(is_calendar_date("2026-02-30")).toBe(false);
    expect(is_calendar_date("2026-12-29")).toBe(true);
  });
});
