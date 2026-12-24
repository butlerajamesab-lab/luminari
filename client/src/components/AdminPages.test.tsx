import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";

const account = vi.hoisted(() => ({ user: null as { role: string } | null, loading: false, role_loading: false }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => account }));

import { adminItems } from "./navigation";
import { AdminPages } from "./AdminPages";
import { is_admin_page } from "@/lib/admin-pages";

const open = (path: string) => renderToStaticMarkup(<Router ssrPath={path}><AdminPages><p>the page</p></AdminPages></Router>);
beforeEach(() => Object.assign(account, { user: null, loading: false, role_loading: false }));

describe("administrator pages", () => {
  it("cover every page in the Admin menu and every /admin and Mission Control address", () => {
    expect(adminItems.filter(item => !is_admin_page(item.path))).toEqual([]);
    const routes = [...readFileSync("client/src/App.tsx", "utf8").matchAll(/path="(\/[^"]*)"/g)].map(match => match[1]);
    const admin_routes = routes.filter(path => /^\/(admin|mission-control|sovereign-control|ingestion-control)\b/.test(path));
    expect(admin_routes.length).toBeGreaterThan(8);
    expect(admin_routes.filter(path => !is_admin_page(path))).toEqual([]);
  });

  it("show a visitor one sentence and Sign in, whatever way the address is written", () => {
    for (const path of ["/admin/users", "/Admin/Users/", "//mission-control/full"]) {
      const markup = open(path);
      expect(markup).toContain("This page is for the Lighthouse administrator.");
      expect(markup).toContain("Sign in");
      expect(markup).not.toContain("the page</p>");
    }
  });

  it("don't ask a signed-in person to sign in again", () => {
    account.user = { role: "user" };
    expect(open("/repair")).toContain("This page is for the Lighthouse administrator.");
    expect(open("/repair")).not.toContain("Sign in");
  });

  it("wait for the server to say who this is", () => {
    Object.assign(account, { user: { role: "user" }, role_loading: true });
    expect(open("/sovereign-control")).toContain("Checking your account");
  });

  it("open for the administrator, and every other page opens for anyone", () => {
    for (const path of ["/", "/dashboard", "/administrative-help", "/find-help"]) expect(open(path)).toContain("the page");
    account.user = { role: "admin" };
    expect(open("/admin/users")).toContain("the page");
  });
});
