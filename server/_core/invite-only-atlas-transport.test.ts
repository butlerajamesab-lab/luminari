import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  context: vi.fn(async () => ({ user: null })),
  resolve: vi.fn(async () => null),
}));
vi.mock("../db", () => ({ query_with_diagnostics: mocks.query }));
vi.mock("./context", () => ({
  createContext: mocks.context,
  resolve_user_for_procedure: mocks.resolve,
  handoff_admitted_invite_gate_context: vi.fn(),
}));

import { invite_only_gate, is_atlas_bridge_transport } from "./invite-only-gate";
import { atlas_domain3_receipt_router } from "../routes/atlas-domain3-receipt-router";

const accepted = "a".repeat(40);
const invalid = "b".repeat(40);
const stamp = "2026-11-29T00:00:00Z";
const receipt = {
  live_data_signal_id: "signal-id", signal_hash: "hash",
  governance_status: "registered", registered_at: stamp,
  retirement_receipt_id: "retirement-id", semantic_key: "key",
  retirement_hash: "retirement-hash", retired_at: stamp,
  status: "completed", streams_registered: 1, snapshot_hash: "snapshot-hash",
  observed_at: stamp,
};

describe("invite-only gate with actual Atlas transport router", () => {
  let server: Server;
  let base: string;
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv("LIGHTHOUSE_INVITE_ONLY", "true");
    mocks.query.mockImplementation(async (sql: string, args: unknown[]) => {
      if (sql.includes("require_signal_bridge_token_v1") && args[0] !== accepted) {
        throw Object.assign(new Error("signal_bridge_authentication_failed"), { code: "28000" });
      }
      return { rows: [receipt], rowCount: 1 };
    });
    const app = express();
    app.use(express.json());
    app.use(invite_only_gate);
    app.use("/api/atlas-domain3", atlas_domain3_receipt_router);
    app.all("/api/private-test", (_req, res) => res.json({ leaked: true }));
    server = await new Promise<Server>(resolve => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  });
  async function post(path: string, token?: string) {
    return fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { "x-atlas-domain3-token": token } : {}) },
      body: JSON.stringify({ streams: [], snapshot_hash: "snapshot-hash" }),
    });
  }
  for (const endpoint of ["receipt", "retirement", "streams"]) {
    const path = "/api/atlas-domain3/" + endpoint;
    it("authenticates " + endpoint + " using its scoped token, not a human login", async () => {
      const response = await post(path, accepted);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true });
      expect(mocks.context).not.toHaveBeenCalled();
      expect(mocks.query.mock.calls[0]![0]).toContain("private.require_signal_bridge_token_v1");
      expect(mocks.query.mock.calls[0]![0]).toContain("live_data_signal_write");
      expect(mocks.query.mock.calls[0]![1][0]).toBe(accepted);
    });
    it("rejects absent and invalid " + endpoint + " tokens", async () => {
      const missing = await post(path);
      expect(missing.status).toBe(401);
      expect(await missing.json()).toMatchObject({ error: "signal_bridge_authentication_failed" });
      expect(mocks.query).not.toHaveBeenCalled();
      const wrong = await post(path, invalid);
      expect(wrong.status).toBe(401);
      expect(await wrong.json()).toMatchObject({ error: "signal_bridge_authentication_failed" });
      expect(mocks.query).toHaveBeenCalledTimes(1);
      expect(mocks.context).not.toHaveBeenCalled();
    });
  }
  it("does not authorize unrelated routes or alternate methods with the bridge token", async () => {
    const response = await post("/api/private-test", accepted);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "invite_only_sign_in_required" });
    const get = await fetch(base + "/api/atlas-domain3/streams", { headers: { "x-atlas-domain3-token": accepted } });
    expect(get.status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.context).toHaveBeenCalledTimes(2);
    for (const path of ["/api/atlas-domain3", "/api/atlas-domain3/streams/extra", "/api/atlas-domain3/streams/", "/API/atlas-domain3/streams", "/api//atlas-domain3/streams", "/api/atlas-domain3/%73treams"]) {
      expect(is_atlas_bridge_transport("POST", path)).toBe(false);
    }
  });
});
