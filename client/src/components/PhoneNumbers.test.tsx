import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { NoPhone, PhoneNumbers } from "./PhoneNumbers";

const shown = (value: string | null) => renderToStaticMarkup(<PhoneNumbers value={value} className="pill" />);

it("makes the whole line the link when there is one number", () => {
  expect(shown("203-731-5200 (crisis 24/7)")).toMatch(/^<a href="tel:\+12037315200" class="pill">.*203-731-5200 \(crisis 24\/7\).*<\/a>$/);
});

it("links each number on its own when there are several, and keeps the words", () => {
  const markup = shown("888-201-1014 (statewide) · 211 (King County)");
  expect(markup).toContain('<a href="tel:+18882011014" class="underline underline-offset-2">888-201-1014</a> (statewide) · <a href="tel:211" class="underline underline-offset-2">211</a> (King County)');
});

it("says there is no number instead of showing one nobody can dial", () => {
  for (const value of ["52644", "N/A", null]) expect(shown(value)).toBe('<span class="text-sm">No phone number on file</span>');
});

it("says when an entry's number can't be shown, and points to crisis numbers only from crisis help", () => {
  const without = (entry: { phone_not_shown?: boolean; is_crisis_help?: boolean }) => renderToStaticMarkup(<NoPhone entry={entry} />);
  expect(without({ is_crisis_help: true })).toBe("<p>No phone number on file</p>");
  expect(without({ phone_not_shown: true })).toMatch(/^<p>We don(&#x27;|')t have a working phone number for this entry yet\.<\/p>$/);
  expect(without({ phone_not_shown: true, is_crisis_help: true })).toMatch(/yet\. <a href="\/mental-health".*>See crisis numbers you can call or text now<\/a><\/p>$/);
});

it("is the only way a page turns a stored phone into a call link", () => {
  const files = readdirSync("client/src", { recursive: true, encoding: "utf8" }).filter(file => /\.tsx?$/.test(file) && !/\.test\./.test(file));
  const built_by_hand = files.filter(file => /["'`]tel:\$\{/.test(readFileSync(join("client/src", file), "utf8")));
  // Find Help links numbers inside its own checked sentences.
  expect(built_by_hand).toEqual([join("pages", "FindHelp.tsx")]);
});
