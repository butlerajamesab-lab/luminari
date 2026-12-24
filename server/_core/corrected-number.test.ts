import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { correct_number_in, correct_number_in_json, correct_number_in_text } from "./corrected-number";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./trpc";

describe("the hotline number in stored text", () => {
  it.each([
    ["800-363-4276", "866-363-4276"],
    ["800.363.4276", "866.363.4276"],
    ["800 363 4276", "866 363 4276"],
    ["8003634276", "8663634276"],
    ["(800) 363-4276", "(866) 363-4276"],
    ["(800)363-4276", "(866)363-4276"],
    ["1-800-363-4276", "1-866-363-4276"],
    ["1 (800) 363-4276", "1 (866) 363-4276"],
    ["1.800.363.4276", "1.866.363.4276"],
    ["+1 800 363 4276", "+1 866 363 4276"],
    ["+18003634276", "+18663634276"],
    ["800\u2011363\u20134276", "866\u2011363\u20134276"],
    ["800\u00a0363\u00a04276", "866\u00a0363\u00a04276"],
    ["800-363-\n4276", "866-363-\n4276"],
    ["800-END-HARM = 800-363-4276 (24/7)\ndcyf.wa.gov", "866-END-HARM = 866-363-4276 (24/7)\ndcyf.wa.gov"],
    ["1-800-ENDHARM", "1-866-ENDHARM"],
    ["Call DCYF.800-363-4276, day or night.", "Call DCYF.866-363-4276, day or night."],
    ["tel:+18003634276", "tel:+18663634276"],
    ["800-363-4276 or 800-363-4276", "866-363-4276 or 866-363-4276"],
  ])("%j is put right", (stored, shown) => {
    expect(correct_number_in_text(stored)).toBe(shown);
  });

  it.each([
    "866-363-4276", "800-363-4277", "800-363-42761", "5800-363-4276", "801-363-4276", "800-636-4276", "363-4276",
    "888-363-4276", "800-422-4453", "Do no harm in the 800 cases", "Section 800, 363 people, 4276 forms", "RCW 26.44.030",
  ])("%j is left alone", text => {
    expect(correct_number_in_text(text)).toBe(text);
  });
});

describe("the number inside an answer", () => {
  const stored = () => ({
    phone: "800-363-4276",
    description: "Report abuse: 800-363-4276",
    metadata: { original_record: { contact: "800-END-HARM = 800-363-4276 (24/7)" } },
    contacts: [{ contact_value: "(800) 363-4276" }, { contact_value: "211" }],
    updated: new Date(0),
    count: 4276,
    none: null,
  });

  it("is put right in every field, and the stored answer isn't changed", () => {
    const answer = stored();
    const shown = correct_number_in(answer);
    expect(shown.phone).toBe("866-363-4276");
    expect(shown.description).toBe("Report abuse: 866-363-4276");
    expect(shown.contacts[0].contact_value).toBe("(866) 363-4276");
    expect(shown.metadata.original_record.contact).toBe("866-END-HARM = 866-363-4276 (24/7)");
    expect(shown.contacts[1]).toBe(answer.contacts[1]);
    expect(shown.updated).toBe(answer.updated);
    expect(answer).toEqual(stored());
  });

  it("returns the same object when there is nothing to put right", () => {
    const answer = { rows: [{ phone: "866-363-4276" }], when: new Date(0) };
    expect(correct_number_in(answer)).toBe(answer);
  });

  const read = () => stored();
  const app = router({
    directory: router({ public: publicProcedure.query(read), member: protectedProcedure.query(read), admin: adminProcedure.query(read), save: protectedProcedure.mutation(read) }),
    documents: router({ get: protectedProcedure.query(() => ({ text: "They told me to call 800-363-4276." })) }),
  });
  const caller = app.createCaller({ user: { id: 1, role: "admin", login_method: "test" }, auth: { auth_status: "authenticated" } } as any);

  it.each(["public", "member", "admin", "save"] as const)("is put right on every kind of call: %s", async kind => {
    expect((await caller.directory[kind]()).phone).toBe("866-363-4276");
  });

  it("stays as written in a person's own file", async () => {
    expect((await caller.documents.get()).text).toBe("They told me to call 800-363-4276.");
  });
});

describe("the number outside tRPC", () => {
  let server: Server;
  beforeAll(async () => {
    const app = express();
    app.use("/api", correct_number_in_json);
    app.get("/api/offices/place", (_req, res) => { res.status(201).json({ rows: [{ phone: "800-363-4276" }] }); });
    server = createServer(app);
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  });
  afterAll(() => new Promise(done => server.close(done)));

  it("is put right in a JSON route", async () => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/offices/place`);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ rows: [{ phone: "866-363-4276" }] });
  });

  it.each(["server/_core/index.ts", "server/core/index.ts"])("%s puts it in front of every route", file => {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");
    const use = source.indexOf('app.use("/api", correct_number_in_json)');
    expect(use).toBeGreaterThan(0);
    for (const route of ["/api/offices", "/api/civic-map", "/api/system"]) expect(source.indexOf(`app.use("${route}"`), route).toBeGreaterThan(use);
  });
});

it("is put right in a letter the server turns into a file", async () => {
  const saved: string[] = [];
  vi.resetModules();
  vi.doMock("../db", () => ({ db: { execute: async () => [[{ doc_id: "d1", document_title: "Letter", document_content: "Report line: 800-363-4276", created_at: 0 }]] } }));
  vi.doMock("../storage", () => ({ storagePut: async (_key: string, body: Buffer) => { saved.push(body.toString("utf-8")); return { url: "made-up" }; } }));
  const { exportDocumentTXT } = await import("../document-export-service");
  await exportDocumentTXT("d1");
  expect(saved[0]).toContain("866-363-4276");
  expect(saved[0]).not.toContain("800-363-4276");
});
