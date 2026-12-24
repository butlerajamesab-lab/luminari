import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const source = vi.hoisted(() => {
  process.env.SINGLE_OPERATOR_PUBLIC_READ = "1"; // read once, when the server starts
  return { open: vi.fn(), check: vi.fn() };
});
vi.mock("./services/registry-source-read-check", () => ({ check_registry_source_read: source.check }));
vi.mock("./services/current-corpus-page-reader", async original => ({ ...await original<object>(), open_current_graph_source: source.open }));
import { appRouter } from "./routers";

const caller = (role?: "admin" | "user") => appRouter.createCaller({
  user: role ? { id: 1, role, login_method: "supabase" } : null,
  auth: { auth_status: role ? "authenticated" : "unauthenticated" }, req: { headers: {} }, res: {},
} as never).canonicalCore;

beforeEach(() => {
  source.open.mockReset().mockResolvedValue({ status: "private_source_available", url: "https://files.example/x" });
  source.check.mockReset().mockResolvedValue({ status: "read" });
});
afterAll(() => { delete process.env.SINGLE_OPERATOR_PUBLIC_READ; });

describe("private sources with public reading switched on", () => {
  it("refuses both when nobody signed in", async () => {
    await expect(caller().graph_node_source_link({ node_id: "object:d" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller().registry_source_read_check({ object_name: "source.docx" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(source.open).not.toHaveBeenCalled();
    expect(source.check).not.toHaveBeenCalled();
  });

  it("refuses both to an ordinary member, and answers the admin", async () => {
    await expect(caller("user").graph_node_source_link({ node_id: "object:d" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(source.open).not.toHaveBeenCalled();
    expect(await caller("admin").graph_node_source_link({ node_id: "object:d" })).toMatchObject({ url: "https://files.example/x" });
    await expect(caller("user").registry_source_read_check({ object_name: "source.docx" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await caller("admin").registry_source_read_check({ object_name: "source.docx" })).toEqual({ status: "read" });
  });
});
