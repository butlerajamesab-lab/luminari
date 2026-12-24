import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isRegisteredClientRoute } from "@shared/client-route-registry";

const pages = (readdirSync(__dirname, { recursive: true }) as string[])
  .filter(name => /\.tsx?$/.test(name) && !name.includes(".test."))
  .map(name => ({ name, source: readFileSync(path.join(__dirname, name), "utf8") }));

/** The addresses a source text sends a person to. An address with a value in it, such as `/case/${id}`, gets a made-up one. */
function targets_in(source: string, before_the_address: RegExp): string[] {
  const address = /(["'`])(\/(?:\$\{[^}]*\}|(?!\1)[^?#])*)/;
  return [...source.matchAll(new RegExp(before_the_address.source + address.source, "g"))]
    .map(match => match[2].replace(/\$\{[^}]*\}/g, "1"));
}
const BUTTONS = /\b(?:navigate|onNavigate|setLocation|set_location)\(\s*/;
const LINKS = /\b(?:href|to)["']?\s*(?:=\s*\{?|:)\s*/;

describe("buttons and links that change the page", () => {
  it.each([["buttons", BUTTONS, 100], ["links", LINKS, 100]] as const)("%s all go to a page that exists", (_kind, pattern, at_least) => {
    const targets = pages.flatMap(({ name, source }) => targets_in(source, pattern).map(target => ({ name, target })));
    expect(targets.length).toBeGreaterThan(at_least);
    // Files and downloads the server sends itself aren't pages; server/mounted-addresses.test.ts checks those.
    expect(targets.filter(({ target }) => !target.startsWith("/api/") && !isRegisteredClientRoute(target))).toEqual([]);
  });

  it("would catch a page that doesn't", () => {
    expect(isRegisteredClientRoute("/benefits-navigator")).toBe(false);
    expect(isRegisteredClientRoute("/benefits")).toBe(true);
    expect(targets_in('{ label: "x", href: "/foia-tracking" } <Link href={`/no-page/${id}/edit?a=1`}>', LINKS)).toEqual(["/foia-tracking", "/no-page/1/edit"]);
  });
});
