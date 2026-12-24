import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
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
    expect(addresses.filter(({ path: mounted }) => !/^\/[\w/:.*-]+$/.test(mounted))).toEqual([]);
  });

  it("is what Sovereign Control is shown, beside every page the site has", async () => {
    const app = express().use("/api/system", systemVisibilityRouter).get("/api/made-up/:id", () => undefined);
    const server = (await vi.importActual<typeof import("http")>("http")).createServer(app);
    await new Promise<void>(ready => server.listen(0, "127.0.0.1", ready));
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/system/routes`);
      const { frontend, backend } = await response.json();
      expect(frontend.routes.map((route: { path: string }) => route.path)).toEqual([...REGISTERED_CLIENT_ROUTE_PATTERNS]);
      expect(frontend.routes.every((route: any) => route.registered && route.component_slug && route.layer)).toBe(true);
      expect(frontend.total).toBe(frontend.routes.length);
      expect(backend.mounts).toContainEqual({ method: "GET", path: "/api/made-up/:id", source: "route" });
      expect(backend.mounts).toContainEqual({ method: "GET", path: "/api/system/routes", source: "route" });
      expect(backend.total).toBe(backend.mounts.length);
    } finally {
      server.close();
    }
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
