import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { Router } from "wouter";

const account = vi.hoisted(() => ({ isAuthenticated: false, loading: false }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => account }));

import { AfterSignIn, SignInMessage } from "./SignInNotice";

beforeEach(() => Object.assign(account, { isAuthenticated: false, loading: false }));
const words = (markup: string) => markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const on = (path: string, element: JSX.Element) => renderToStaticMarkup(<Router ssrPath={path}>{element}</Router>);
const empty = <AfterSignIn to_see="your cases"><p>No cases yet</p></AfterSignIn>;

it("says why a page is empty, and brings the person back to it after signing in", () => {
  const notice = on("/foia", <SignInMessage reason="sign_in" />);
  expect(words(notice)).toBe("Parts of this page are empty because you&#x27;re not signed in. Sign in");
  expect(notice).toContain('href="/login?interactive=1&amp;redirect=%2Ffoia"');
  expect(on("/foia", <SignInMessage reason="not_admitted" />)).not.toContain("href");
});

it("tells a visitor to sign in instead of saying there is nothing", () => {
  expect(words(on("/cases", empty))).toBe("Sign in to see your cases.");
  account.isAuthenticated = true;
  expect(words(on("/cases", empty))).toBe("No cases yet");
  account.loading = true;
  expect(on("/cases", empty)).toBe("");
});

it("no page asks a visitor to select a case", () => {
  for (const file of readdirSync("client/src/pages").filter(name => name.endsWith(".tsx") && !name.includes(".test."))) {
    const page = readFileSync(`client/src/pages/${file}`, "utf8");
    if (page.includes("Select a case first")) expect(page, file).toMatch(/<AfterSignIn to_see="your cases">\s*<p[^>]*>Select a case first/);
  }
});
