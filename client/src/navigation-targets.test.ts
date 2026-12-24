import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isRegisteredClientRoute } from "@shared/client-route-registry";

const targets = (readdirSync(__dirname, { recursive: true }) as string[])
  .filter(name => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
  .flatMap(name =>
    [...readFileSync(path.join(__dirname, name), "utf8").matchAll(/\b(?:navigate|setLocation|set_location)\(\s*(["'`])(\/[^"'`?#$]*)(["'`?#])/g)]
      .map(match => ({ name, target: match[2] })));

describe("buttons that change the page", () => {
  it("all go to a page that exists", () => {
    expect(targets.length).toBeGreaterThan(100);
    expect(targets.filter(({ target }) => !isRegisteredClientRoute(target))).toEqual([]);
  });

  it("would catch a page that doesn't", () => {
    expect(isRegisteredClientRoute("/benefits-navigator")).toBe(false);
    expect(isRegisteredClientRoute("/benefits")).toBe(true);
  });
});
