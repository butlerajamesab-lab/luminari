import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { createTRPCClient, TRPCClientError } from "@trpc/client";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { DrizzleQueryError } from "drizzle-orm";
import express from "express";
import superjson from "superjson";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { trpc_links } from "../../client/src/lib/trpc-links";
import { appRouter, type AppRouter } from "../routers";
import { notificationRuntimeTrpcMiddleware } from "./notification-runtime-trpc-middleware";
import { keep_query_values_out_of_logs } from "./log-privacy";
import { refuse_typed_words_in_address, REFUSED_MESSAGE } from "./typed-words-in-body";

const SENTENCE = "My made-up landlord on Example Street locked me out";
const lookups = Object.entries((appRouter as any)._def.procedures as Record<string, any>)
  .filter(([, procedure]) => procedure._def.type === "query").map(([path]) => path);

let server: Server;
let base = "";
const addresses: { method: string; url: string }[] = [];

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => { addresses.push({ method: req.method, url: req.originalUrl }); next(); });
  app.use(express.json());
  app.use("/api/trpc", refuse_typed_words_in_address, notificationRuntimeTrpcMiddleware,
    createExpressMiddleware({
      router: appRouter,
      createContext: ({ req, res }) => ({ req, res, user: null, auth: { auth_status: "unauthenticated" } }) as any,
      allowMethodOverride: true,
    }));
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/trpc`;
});
afterAll(() => new Promise(resolve => server.close(resolve)));

const carries = (url: string) => /landlord|Example|locked/i.test(decodeURIComponent(url));
const get = (path: string, input?: unknown, batch = false) => fetch(`${base}/${path}${input === undefined ? "" : `?${batch ? "batch=1&" : ""}input=${encodeURIComponent(JSON.stringify(input))}`}`);

describe("typed words travel in the body", () => {
  it("answers a real lookup sent the way the app sends it, with nothing typed in the address", async () => {
    addresses.length = 0;
    const client = createTRPCClient<AppRouter>({ links: trpc_links(fetch, base) });
    const [matches, categories] = await Promise.all([
      client.benefits.match.query({ situation_text: `${SENTENCE}. I lost my job and can't cope.`, state_code: "WA" }),
      client.benefits.categories.query({ state_code: "WA" }),
    ]);
    expect(Array.isArray(matches)).toBe(true);
    expect(categories.length).toBeGreaterThan(10);
    expect(addresses.length).toBeGreaterThan(0);
    for (const { method, url } of addresses) {
      expect(method).toBe("POST");
      expect(url).not.toContain("input=");
      expect(carries(url)).toBe(false);
    }
  });

  it("sends every lookup the app has as a POST with a bare address", async () => {
    expect(lookups.length).toBeGreaterThan(300);
    const sent: { url: string; init?: RequestInit }[] = [];
    const client = createTRPCClient<AppRouter>({ links: trpc_links((async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), init });
      throw new Error("not sent");
    }) as any, "/api/trpc") });
    for (const path of lookups) {
      await (path.split(".").reduce((at: any, key) => at[key], client) as any).query({ typed: SENTENCE }).catch(() => {});
    }
    expect(sent).toHaveLength(lookups.length);
    for (const { url, init } of sent) {
      expect(init?.method).toBe("POST");
      expect(url).not.toContain("input=");
      expect(carries(url)).toBe(false);
      expect(String(init?.body)).toContain("landlord");
    }
  });

  it("refuses text in the address for every lookup, notifications included", async () => {
    for (const path of [...lookups, "notifications.list"]) {
      const response = await get(path, superjson.serialize({ typed: SENTENCE }));
      expect(response.status, path).toBe(405);
      expect(await response.text()).not.toContain("landlord");
    }
  });

  it("tells an old open tab to reload, in words its page can show", async () => {
    const batch = await get("benefits.match,benefits.categories", { 0: superjson.serialize({ situation_text: SENTENCE }), 1: superjson.serialize(undefined) }, true);
    expect(batch.status).toBe(405);
    const answers = await batch.json();
    expect(answers).toHaveLength(2);
    expect(superjson.deserialize<any>(answers[0].error).message).toBe(REFUSED_MESSAGE);

    const old_tab = createTRPCClient<AppRouter>({ links: [(await import("@trpc/client")).httpBatchLink({ url: base, transformer: superjson })] });
    const error = await old_tab.benefits.match.query({ situation_text: SENTENCE }).catch(caught => caught);
    expect(error).toBeInstanceOf(TRPCClientError);
    expect(error.message).toBe(REFUSED_MESSAGE);
  });

  it("still answers a lookup by GET when it carries no text", async () => {
    expect((await get("benefits.categories")).status).toBe(200);
    expect((await get("benefits.categories", { 0: superjson.serialize(undefined) }, true)).status).toBe(200);
  });

  it.each(["server/_core/index.ts", "server/core/index.ts"])("%s takes lookups the way the app sends them", (file) => {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");
    const mount = source.slice(source.indexOf('"/api/trpc"'));
    const adapter = mount.indexOf("createExpressMiddleware({");
    expect(mount.slice(0, adapter)).toContain("refuse_typed_words_in_address,");
    expect(mount.slice(adapter, mount.indexOf("})", adapter))).toContain("allowMethodOverride: true");
  });

  it("still refuses to change anything by GET", async () => {
    expect((await get("cases.create", superjson.serialize({ count: 1 }))).status).toBe(405);
  });
});

describe("our logs keep the reason and leave the words out", () => {
  const failed = () => new DrizzleQueryError("select * from resources where name ilike $1", [`%${SENTENCE}%`], Object.assign(new Error("connection lost"), { code: "08006" }));
  it.each([
    ["the error", () => failed()],
    ["its message", () => failed().message],
    ["its stack", () => failed().stack],
    ["a message built from it", () => `Search failed: ${failed().message}`],
    ["a record holding it", () => ({ label: "search", error: failed().message, inner: { error: failed() } })],
    ["an error caused by it", () => new Error("Search failed", { cause: failed() })],
    ["an error that copies its message", () => new Error(failed().message)],
  ])("%s", (_name, make) => {
    const written: unknown[] = [];
    const write = vi.fn((...args: unknown[]) => { written.push(...args); });
    const target = { log: write, info: write, warn: write, error: write };
    keep_query_values_out_of_logs(target as any);
    target.error("[Search]", make());
    const text = written.map(entry => typeof entry === "string" ? entry : require("node:util").inspect(entry, { depth: 6 })).join("\n");
    expect(text).toContain("select * from resources");
    expect(text).not.toContain("landlord");
  });

  it("leaves other errors as they are", () => {
    const write = vi.fn();
    const target = { log: write, info: write, warn: write, error: write };
    keep_query_values_out_of_logs(target as any);
    const plain = new Error("timeout");
    target.warn("[DB]", plain, 3, null);
    expect(write).toHaveBeenCalledWith("[DB]", plain, 3, null);
  });
});
