import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ query: vi.fn(), open: vi.fn() }));
vi.mock("./db", async original => ({ ...await original<object>(), query_with_diagnostics: bridge.query }));
vi.mock("./services/current-corpus-page-reader", () => ({
  open_current_graph_source: bridge.open, read_current_graph_source: vi.fn(), read_current_graph_node_page: vi.fn(),
  read_current_graph_edge_page: vi.fn(), read_current_unresolved_relationship_page: vi.fn(),
}));
import { canonicalCoreRouter } from "./routers/canonical-core-router";

const bytes = Buffer.from("made-up file contents");
const sha256 = createHash("sha256").update(bytes).digest("hex");
const caller = (role?: "admin" | "user") => canonicalCoreRouter.createCaller({
  user: role ? { id: 1, role } : null, auth: { auth_status: role ? "authenticated" : "unauthenticated" },
} as never);
const request = vi.fn();

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
  vi.stubGlobal("fetch", request);
  bridge.query.mockReset().mockResolvedValue({ rows: [{ byte_size: bytes.length, content_sha256: sha256 }] });
  bridge.open.mockReset().mockResolvedValue({ status: "private_source_available", url: "https://test.supabase.co/signed" });
  request.mockReset().mockImplementation(async (url: string) =>
    String(url).includes("/authenticated/") ? new Response(bytes) : new Response("private", { status: 400 }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("one read of a private registry file", () => {
  it("reads it with the server key and returns only its size and fingerprint", async () => {
    const result = await caller("admin").registry_source_read_check({ object_name: "source.docx" });
    expect(result).toEqual({ status: "read", byte_size: bytes.length, sha256, matches_recorded_sha256: true });
    expect(request.mock.calls.every(([url]) => String(url).includes("/State%20Enriched%20Registry%20bucket/source.docx"))).toBe(true);
    expect(request.mock.calls.at(-1)?.[1].headers.Authorization).toBe("Bearer test-only");
  });

  it("only reads the database, and only a file the registry already lists", async () => {
    await caller("admin").registry_source_read_check({ object_name: "source.docx" });
    expect(bridge.query).toHaveBeenCalledTimes(1);
    expect(bridge.query.mock.calls[0][0]).toMatch(/^select /);
    expect(bridge.query.mock.calls[0][1]).toEqual(["State Enriched Registry bucket", "source.docx"]);
    request.mockClear();
    bridge.query.mockResolvedValue({ rows: [] });
    expect(await caller("admin").registry_source_read_check({ object_name: "other.docx" })).toEqual({ status: "not_registered" });
    expect(await caller("admin").registry_source_read_check({ object_name: "TRIBAL.docx" })).toEqual({ status: "held" });
    expect(request).not.toHaveBeenCalled();
  });

  it("says why a read failed without repeating what storage answered", async () => {
    request.mockResolvedValue(new Response("secret detail", { status: 403 }));
    expect(await caller("admin").registry_source_read_check({ object_name: "source.docx" }))
      .toEqual({ status: "failed", reason: "storage_download_http_403" });
    request.mockRejectedValue(new Error("connect failed to https://test.supabase.co with test-only"));
    expect(await caller("admin").registry_source_read_check({ object_name: "source.docx" }))
      .toEqual({ status: "failed", reason: "storage_read_failed" });
  });

  it("is for the admin only", async () => {
    await expect(caller("user").registry_source_read_check({ object_name: "source.docx" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().registry_source_read_check({ object_name: "source.docx" })).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});

describe("the link to a private source", () => {
  it("is given to the admin and refused to everyone else", async () => {
    expect((await caller("admin").graph_node_source_link({ node_id: "object:d" })).url).toBe("https://test.supabase.co/signed");
    bridge.open.mockClear();
    await expect(caller("user").graph_node_source_link({ node_id: "object:d" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().graph_node_source_link({ node_id: "object:d" })).rejects.toThrow();
    expect(bridge.open).not.toHaveBeenCalled();
  });
});
