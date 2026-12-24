import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import express, { type Express, type RequestHandler } from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Builds the live server's own app, and never opens a port, a database or a timer. */
const live = vi.hoisted(() => ({ app: null as unknown }));
vi.mock("dotenv/config", () => ({}));
vi.mock("http", async (original) => ({
  ...await original<typeof import("http")>(),
  createServer: (app: unknown) => { live.app = app; return { listen: () => undefined }; },
}));
vi.mock("net", async (original) => {
  const fake = { createServer: () => ({ listen: (_port: number, ready: () => void) => ready(), close: (done: () => void) => done(), on: () => undefined }) };
  return { ...await original<typeof import("net")>(), ...fake, default: fake };
});
vi.mock("./_core/vite", () => ({ serveStatic: () => undefined, setupVite: async () => undefined }));
vi.mock("./services/fresh-state-enrichment-reconciliation-v1", () => ({}));
vi.mock("./services/fresh-corpus-atomic-startup", () => ({}));
vi.mock("./services/fresh-corpus-atomic-sql-recovery-startup", () => ({}));

import { IMPORT_IS_CONNECTED } from "../client/src/lib/not-ready-yet";
import { REGISTERED_CLIENT_ROUTE_PATTERNS } from "../shared/client-route-registry";
import { requireExpressAdminOrSystemReadToken } from "./_core/express-admin-middleware";
import { mounted_addresses, type MountedAddress } from "./mounted-addresses";
import { systemVisibilityRouter } from "./routes/system-visibility-router";

let addresses: MountedAddress[] = [];
const stop_signals = process.listeners("SIGTERM");
afterAll(() => {
  for (const added of process.listeners("SIGTERM")) if (!stop_signals.includes(added)) process.off("SIGTERM", added);
});
beforeAll(async () => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
  await import("./_core/index");
  await vi.waitFor(() => expect(live.app).toBeTruthy());
  addresses = mounted_addresses(live.app as Express);
}, 120_000);

/** Stands for a part of an address that a page fills in while it runs. */
const ANY = "*";

/** Whether the server answers an address a page asks for, whatever the method. */
const is_answered = (asked: string) => addresses.some(({ method, path: mounted }) => {
  if (method === "USE") return asked === mounted || asked.startsWith(`${mounted}/`);
  const want = asked.split("/"), have = mounted.split("/");
  return want.length === have.length && have.every((part, i) => part.startsWith(":") || want[i] === ANY || part === want[i]);
});

describe("the list of addresses", () => {
  it("is what the live server really has", () => {
    const paths = addresses.map(({ path: mounted }) => mounted);
    expect(paths).toEqual(expect.arrayContaining(["/api/trpc", "/api/health", "/api/system/routes", "/api/upload", "/api/export/:type", "/api/invites/redeem", "/api/docket/bill/:bill_id", "/api/executor/run_stream"]));
    // Each of these was on the old hand-typed list after the live server had stopped answering it.
    for (const lost of ["/api/docket-upload", "/api/cda-export", "/api/bundle-sync", "/api/bundle-download", "/api/ui-editor", "/api/healer"]) {
      expect(paths.filter(mounted => mounted.startsWith(lost))).toEqual([]);
    }
    // An address that answers every method is one line, and so is one with its own guard in front.
    const lines_for = (start: string) => addresses.filter(({ path: mounted }) => mounted.startsWith(start)).map(({ method, path: mounted }) => `${method} ${mounted}`);
    expect(lines_for("/api/corpus-footprint")).toEqual(["GET /api/corpus-footprint"]);
    expect(lines_for("/api/oauth/").concat(lines_for("/api/stripe/")).filter(line => !line.startsWith("ALL ") && !line.startsWith("POST "))).toEqual([]);
    expect(addresses.some(({ method }) => method === "ALL")).toBe(true);
    expect(new Set(addresses.map(({ method }) => method)).size).toBeLessThan(8);
    expect(addresses.filter(({ path: mounted }) => !/^\/[\w/:.*-]+$/.test(mounted))).toEqual([]);
  });

  /** Asks for the list the way a browser or the read token does. */
  const ask = async (gate: RequestHandler, headers: Record<string, string> = {}) => {
    const app = express().use("/api/system", gate, systemVisibilityRouter).get("/api/made-up/:id", () => undefined);
    const server = (await vi.importActual<typeof import("http")>("http")).createServer(app);
    await new Promise<void>(ready => server.listen(0, "127.0.0.1", ready));
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/system/routes`, { headers });
      return { status: response.status, kept: response.headers.get("cache-control"), body: await response.json() };
    } finally {
      server.close();
    }
  };
  const signed_in_as = (role: string): RequestHandler => (_req, res, next) => { res.locals.runtime_user = { role }; next(); };

  it("is what Sovereign Control is shown, beside every page the site has", async () => {
    const { kept, body: { frontend, backend } } = await ask(signed_in_as("admin"));
    expect(frontend.routes.map((route: { path: string }) => route.path)).toEqual([...REGISTERED_CLIENT_ROUTE_PATTERNS]);
    expect(frontend.routes.every((route: any) => route.registered && route.component_slug && route.layer)).toBe(true);
    expect(frontend.total).toBe(frontend.routes.length);
    expect(backend.mounts).toContainEqual({ method: "GET", path: "/api/made-up/:id", source: "route" });
    expect(backend.mounts).toContainEqual({ method: "GET", path: "/api/system/routes", source: "route" });
    expect(backend.total).toBe(backend.mounts.length);
    expect(kept).toContain("no-store");
  });

  it("is for the admin", async () => {
    const no_list = { total: 0, mounts: [], note: "Shown to an admin only." };
    expect((await ask(signed_in_as("user"))).body.backend).toEqual(no_list);

    const token = "made-up-read-token-longer-than-32-characters";
    vi.stubEnv("LIGHTHOUSE_SYSTEM_READ_TOKEN", token);
    const with_token = await ask(requireExpressAdminOrSystemReadToken, { "x-lighthouse-system-read-token": token });
    expect(with_token.body.backend).toEqual(no_list);
    expect(with_token.body.frontend.total).toBe(REGISTERED_CLIENT_ROUTE_PATTERNS.length);
    expect(with_token.kept).toContain("no-store");
    expect((await ask(requireExpressAdminOrSystemReadToken)).status).toBe(401);
    vi.unstubAllEnvs();
  });
});

it("every address a page asks for is one the live server answers", () => {
  const asked = (readdirSync("client/src", { recursive: true }) as string[])
    .filter(name => /\.tsx?$/.test(name) && !name.includes(".test."))
    .flatMap(name => [...readFileSync(path.join("client/src", name), "utf8").matchAll(/(["'`])(\/api\/(?:\$\{[^}]*\}|(?!\1)[^?#$])*)(\$\{)?/g)]
      .map(([, , address]) => ({ name, address: address.replace(/([^/])\$\{.*$/, "$1").replace(/\$\{[^}]*\}/g, ANY).replace(/\/$/, "") })));
  expect(asked.length).toBeGreaterThan(40);
  // A page may also name the start of a group of addresses.
  const missing = asked.filter(({ address }) => address !== "/api" && !is_answered(address) && !addresses.some(({ path: mounted }) => mounted.startsWith(`${address}/`)));
  // The import button is off until its address is connected.
  expect(IMPORT_IS_CONNECTED).toBe(false);
  expect(missing).toEqual([{ name: "pages/ImportBundle.tsx", address: "/api/bundle-sync" }]);
  expect(is_answered("/api/no-such-address")).toBe(false);
});
