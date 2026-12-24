import { describe, expect, it } from "vitest";
import { find_phone_numbers, main_phone_number, phone_choices, street_address } from "./contact-details";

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

/** Phone fields copied from stored entries of offices and public lines. */
describe("each number with its own words", () => {
  const choices = (value: string) => phone_choices(value).map(({ label, text, href }) => [label, text, href]);

  it.each([
    ["334-242-3454 · Crisis line: 800-273-8255 (988)", [
      ["Crisis line", "800-273-8255", "tel:+18002738255"], [null, "334-242-3454", "tel:+13342423454"], [null, "988", "tel:988"]]],
    ["Admin 517-347-7000 | MI DV hotline 800-799-7233 (National) | Crisis text: text HOME to 741741", [
      ["MI DV hotline (National)", "800-799-7233", "tel:+18007997233"], ["Crisis text: text HOME to", "741741", "sms:741741"], ["Admin", "517-347-7000", "tel:+15173477000"]]],
    ["503-230-1951 (office) · 800-799-7233 (national DV hotline)", [
      ["national DV hotline", "800-799-7233", "tel:+18007997233"], ["office", "503-230-1951", "tel:+15032301951"]]],
    ["311 │ NYC DV Hotline 800-621-HOPE (4673)", [
      ["NYC DV Hotline", "800-621-HOPE", "tel:+18006214673"], [null, "311", "tel:311"]]],
    ["787-721-7676 | DV Hotline 787-722-2977 (24 hrs) | Toll-Free 800-981-4055 | OPM PR", [
      ["DV Hotline (24 hrs)", "787-722-2977", "tel:+17877222977"], [null, "787-721-7676", "tel:+17877217676"], ["Toll-Free", "800-981-4055", "tel:+18009814055"]]],
    ["671-647-5440 (front desk/clinical services) | 671-647-8833/4 (24-hour Crisis Hotline); 988 (Suicide & Crisis Lifeline)", [
      ["24-hour Crisis Hotline", "671-647-8833/4", "tel:+16716478833"], ["Suicide & Crisis Lifeline", "988", "tel:988"], ["front desk/clinical services", "671-647-5440", "tel:+16716475440"]]],
    ["St. Croix: (340) 712-0096 | St. John: (340) 776-6400; 988 Suicide & Crisis Lifeline", [
      ["Suicide & Crisis Lifeline", "988", "tel:988"], ["St. Croix", "(340) 712-0096", "tel:+13407120096"], ["St. John", "(340) 776-6400", "tel:+13407766400"]]],
    ["808-433-0600 | Toll-free 800-214-1306 | Mental health crisis: 988 (press 1)", [
      ["Mental health crisis (press 1)", "988", "tel:988"], [null, "808-433-0600", "tel:+18084330600"], ["Toll-free", "800-214-1306", "tel:+18002141306"]]],
    ["LSEM: 314-534-4200 · BHR Crisis: 314-469-6644 · 211", [
      ["BHR Crisis", "314-469-6644", "tel:+13144696644"], ["LSEM", "314-534-4200", "tel:+13145344200"], [null, "211", "tel:211"]]],
    ["410-767-7109 | Child abuse hotline 800-332-6347 (24 hrs) | Benefits 800-332-6347", [
      ["Child abuse hotline (24 hrs), Benefits", "800-332-6347", "tel:+18003326347"], [null, "410-767-7109", "tel:+14107677109"]]],
  ])("%s", (value, expected) => expect(choices(value)).toEqual(expected));

  it.each([
    ["202-299-1181 DC DV Hotline: 844-443-5732 (24/7)", ["DC DV Hotline (24/7) 844-443-5732", "202-299-1181"]],
    ["907-465-3347 Anchorage: 907-269-6529 myALASKA.gov", ["907-465-3347", "Anchorage 907-269-6529"]],
    ["800-287-0589 Chittenden Co: 802-863-7605 dcf.vermont.gov/snap", ["800-287-0589", "Chittenden Co 802-863-7605"]],
    ["603-224-3333 Manchester: 603-668-2900 Littleton (North Country): 603-444-8000 nhla.org", ["603-224-3333", "Manchester 603-668-2900", "Littleton (North Country) 603-444-8000"]],
    ["787-625-2900 San Juan: 787-625-2900 Ponce: 787-840-0101 Mayaguez: 787-833-0700 adsef.pr.gov", ["San Juan 787-625-2900", "Ponce 787-840-0101", "Mayaguez 787-833-0700"]],
    ["808-586-5230 Maui: 808-243-5440 Hawaii Island: 808-933-0339 Kauai: 808-274-3060 mybenefits.hawaii.gov", ["808-586-5230", "Maui 808-243-5440", "Hawaii Island 808-933-0339", "Kauai 808-274-3060"]],
    ["855-697-4347 Providence: 401-462-2130 Cranston: 401-462-3000 Pawtucket: 401-462-2000 myRIbenefits.ri.gov", ["855-697-4347", "Providence 401-462-2130", "Cranston 401-462-3000", "Pawtucket 401-462-2000"]],
    ["302-255-9500 New Castle Co: 302-255-9500 Kent Co: 302-739-8220 Sussex Co: 302-856-5380 benefits.delaware.gov", ["New Castle Co 302-255-9500", "Kent Co 302-739-8220", "Sussex Co 302-856-5380"]],
    ["800-852-3345 Manchester: 603-668-2330 Nashua: 603-882-6000 Concord: 603-271-9700 North Country: 603-788-4845 nh.gov/dhhs/snap", ["800-852-3345", "Manchester 603-668-2330", "Nashua 603-882-6000", "Concord 603-271-9700", "North Country 603-788-4845"]],
    ["855-797-4357 Cumberland: 207-822-2000 Penobscot: 207-941-3000 Androscoggin: 207-753-9000 Aroostook: 207-764-0431 maine.gov/mymaineconnection", ["855-797-4357", "Cumberland 207-822-2000", "Penobscot 207-941-3000", "Androscoggin 207-753-9000", "Aroostook 207-764-0431"]],
    ["401-462-0311 855-697-4347 myRIbenefits.ri.gov", ["401-462-0311", "855-697-4347"]],
    ["800-692-7462 · Enrollment: 800-692-7462 (or compass.dhs.pa.gov)", ["Enrollment (or compass.dhs.pa.gov) 800-692-7462"]],
    ["517-241-5324, 800-605-6722 (Michigan.gov)", ["517-241-5324", "800-605-6722"]],
    ["202-673-2200 Crisis line: 888-793-4357", ["Crisis line 888-793-4357", "202-673-2200"]],
    ["217-782-9696 (Springfield) / 312-814-2080 (Chicago)", ["Springfield 217-782-9696", "Chicago 312-814-2080"]],
    ["206-555-0100 main / 206-555-0111 crisis", ["crisis 206-555-0111", "main 206-555-0100"]],
    // Nothing says whose words these are, so they stay with the number they stand in front of.
    ["206-555-0100 Night hotline 206-555-0111 (24/7)", ["Night hotline (24/7) 206-555-0111", "206-555-0100"]],
    ["701-328-2660 | Toll-free 800-582-8032 | TTY 800-366-6888 / 800-366-6889 | Fax 701-328-2031", ["701-328-2660", "Toll-free 800-582-8032", "TTY 800-366-6888", "TTY 800-366-6889"]],
    ["877-734-6277 (24/7). Older guides list 866-363-4276, which is DCYF's child abuse line.", ["24/7 877-734-6277", "Older guides list which is DCYF's child abuse line. 866-363-4276"]],
    ["St. Croix: 340-712-0096 St. Thomas: 340-774-6260", ["St. Croix 340-712-0096", "St. Thomas 340-774-6260"]],
  ])("puts the words with their own number in %s", (value, expected) =>
    expect(phone_choices(value).map(({ label, text }) => [label, text].filter(Boolean).join(" "))).toEqual(expected));

  it("never gives an office the words of the line beside it", () => {
    expect(choices("206-555-0100 main, 800-555-0111 crisis")).toEqual([["crisis", "800-555-0111", "tel:+18005550111"], ["main", "206-555-0100", "tel:+12065550100"]]);
    expect(choices("206-555-0100, Crisis 800-555-0111")).toEqual([["Crisis", "800-555-0111", "tel:+18005550111"], [null, "206-555-0100", "tel:+12065550100"]]);
    expect(choices("Non-crisis 206-555-0100 | Crisis 206-555-0111").map(([label]) => label)).toEqual(["Crisis", "Non-crisis"]);
  });

  it("guesses nothing: a number with no words is the number alone, and 988 isn't moved up for being 988", () => {
    expect(choices("206-555-0100 | 988 | 211")).toEqual([[null, "206-555-0100", "tel:+12065550100"], [null, "988", "tel:988"], [null, "211", "tel:211"]]);
  });

  it("keeps extensions apart, a text line a text line, and a text telephone last", () => {
    expect(choices("206-555-0100 ext. 12 | 206-555-0100 ext. 14").map(([, , href]) => href)).toEqual(["tel:+12065550100,12", "tel:+12065550100,14"]);
    expect(choices("800-799-7233 | Text START to 88788")).toEqual([[null, "800-799-7233", "tel:+18007997233"], ["Text START to", "88788", "sms:88788"]]);
    expect(choices("TTY crisis line 800-787-3224 | 800-799-7233").map(([label]) => label)).toEqual([null, "TTY crisis line"]);
    // A text number that is cut short is no number at all.
    for (const cut of ["Text START to 887", "Text START to 887…"]) expect(choices(cut)).toEqual([]);
  });

  it("leaves out a fax, and finds nothing in a field with no number", () => {
    expect(choices("Fax 206-555-0101 | 206-555-0100")).toEqual([[null, "206-555-0100", "tel:+12065550100"]]);
    expect(phone_choices("Not published")).toEqual([]);
    expect(phone_choices(null)).toEqual([]);
  });
});
