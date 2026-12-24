import { describe, expect, it } from "vitest";
import { find_phone_numbers, main_phone_number, street_address } from "./contact-details";

const links = (value: string | null) => find_phone_numbers(value).map(link => link.href);

/** Values as they are stored in the directory, read December 24, 2026. */
describe("what can be dialed", () => {
  it.each([
    ["202-547-0198", "tel:+12025470198"],
    ["(541) 865-3200", "tel:+15418653200"],
    ["1-202-245-7468", "tel:+12022457468"],
    ["+1 (833) 456-4566", "tel:+18334564566"],
    ["2083454907", "tel:+12083454907"],
    ["(607) 737–4711", "tel:+16077374711"],
    ["(787)\u00a0488-9800", "tel:+17874889800"],
    ["940*382-6712", "tel:+19403826712"],
    ["203-731-5200 (crisis 24/7)", "tel:+12037315200"],
    ["607-732-1979 workforcenewyork.com", "tel:+16077321979"],
    ["+49 6371 9464 8201", "tel:+49637194648201"],
  ])("a full number: %s", (value, href) => expect(links(value)).toEqual([href]));

  it.each([
    ["211", "tel:211"], ["988", "tel:988"], ["911", "tel:911"], ["311 (NYC)", "tel:311"], ["2-1-1", "tel:211"],
    ["Dial or text 211", "tel:211"], ["988 (Press 1) — Veterans Crisis Line", "tel:988"],
    ["Call or text 211 | Online: 211info.org", "tel:211"], ["Dial or text 211 │ Website: nj211.org", "tel:211"],
  ])("a real short number: %s", (value, href) => expect(links(value)).toEqual([href]));

  it.each([
    ["203-932-5711 x11386", "tel:+12039325711,11386"],
    ["304-255-2121, ext. 4770", "tel:+13042552121,4770"],
    ["215-823-5800 x207465", "tel:+12158235800,207465"],
    ["910-488-2120 x0", "tel:+19104882120,0"],
  ])("an extension: %s", (value, href) => expect(links(value)).toEqual([href]));

  it("a text line, opened as a text", () => {
    expect(links("Text HOME to 741741")).toEqual(["sms:741741"]);
    expect(links("Text START to 88788 or call 800-799-7233")).toEqual(["sms:88788", "tel:+18007997233"]);
    expect(main_phone_number("Text HOME to 741741")).toBeNull();
  });

  it.each([
    ["800-814-HOME", ["tel:+18008144663"]],
    ["1-800-MEDICARE", ["tel:+18006334227"]],
    ["800-4-A-CHILD", ["tel:+18004224453"]],
    ["619-319-WORK (9675)", ["tel:+16193199675"]],
    ["1-800-252-JOBS(5627)", ["tel:+18002525627"]],
    ["334-244-9200 | Toll-free 800-325-AHFA (800-325-2432)", ["tel:+13342449200", "tel:+18003252432", "tel:+18003252432"]],
  ])("a number written with letters: %s", (value, hrefs) => expect(links(value)).toEqual(hrefs));
});

describe("two or more numbers in one field", () => {
  it("makes one link each, never one joined number", () => {
    expect(links("888-201-1014 (CLEAR statewide) · 211 (King County)")).toEqual(["tel:+18882011014", "tel:211"]);
    expect(links("LAWMO: 816-474-6750 · Truman: 816-404-1000 · 211")).toEqual(["tel:+18164746750", "tel:+18164041000", "tel:211"]);
    expect(links("225-342-5900 · 800-259-5300")).toEqual(["tel:+12253425900", "tel:+18002595300"]);
  });

  it("never offers a fax number, and keeps a text telephone for last", () => {
    expect(links("212-264-0300 │ Fax 212-264-2450")).toEqual(["tel:+12122640300"]);
    expect(links("208-334-2873 | Fax 208-334-2664 | TTY 208-334-4751")).toEqual(["tel:+12083342873", "tel:+12083344751"]);
    expect(main_phone_number("TTY 800-325-0778 | National 800-772-1213")?.href).toBe("tel:+18007721213");
    expect(main_phone_number("TTY 800-325-0778")?.href).toBe("tel:+18003250778");
  });

  it("says where each number sits, so the words around it stay", () => {
    const value = "Boise: 208-321-2987 | National 866-487-9243";
    for (const link of find_phone_numbers(value)) expect(value.slice(link.start, link.end)).toBe(link.text);
  });
});

describe("what can't be dialed", () => {
  it.each([
    "52644", "10069", "1017", "103", "N/A", "Role", "NOT AVAILABLE", "0000000000", "999-999-9999", "337-000-0000",
    "(225) 111-1111", "800-1888-5252", "8882011014211", "DSN-757-2914", "Not published — use contact form",
    "courts.ca.gov/selfhelp", "211arizona.org", "local_provider_dependent",
    '<w:tcW w:type="pct" w:w="22%"/><w:top w:type="dxa" w:w="60"/>', "",
  ])("%s", value => {
    expect(links(value)).toEqual([]);
    expect(main_phone_number(value)).toBeNull();
  });
  it("nothing", () => expect(links(null)).toEqual([]));
});

it("keeps an address and drops a stray number", () => {
  for (const kept of ["516 Third Ave", "105 S 225 E", "I-20 W", "PO Box 9"]) expect(street_address(kept)).toBe(kept);
  for (const stray of ["40910", "1", "", null]) expect(street_address(stray)).toBeNull();
});
