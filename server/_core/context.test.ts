import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbTimeoutDiagnosticError } from "../db";
import { __testing, createContext } from "./context";
import { invite_only_gate } from "./invite-only-gate";

const { resolveProfileFromSupabaseAuthUser } = __testing;

vi.mock("./user-resolver", () => ({
  get_user_by_open_id_snake: vi.fn(),
  get_user_by_email_snake: vi.fn(),
}));

vi.mock("../db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../db")>();
  return {
    ...actual,
    classify_db_error: vi.fn(),
  };
});

import { classify_db_error } from "../db";
import { get_user_by_email_snake, get_user_by_open_id_snake } from "./user-resolver";

const mockGetByOpenId = vi.mocked(get_user_by_open_id_snake);
const mockGetByEmail = vi.mocked(get_user_by_email_snake);
const mockClassifyDbError = vi.mocked(classify_db_error);

const makeUser = (overrides: Partial<{ id: number; open_id: string; email: string; role: string }> = {}) => ({
  id: overrides.id ?? 1,
  open_id: overrides.open_id ?? "186ad6af-4528-4153-a466-5e3ee1a5165a",
  name: "Test User",
  email: overrides.email ?? "test@example.com",
  login_method: "supabase",
  role: overrides.role ?? "user",
  plan: "free",
  created_at: 0,
  updated_at: 0,
  last_signed_in: 0,
});

describe("resolveProfileFromSupabaseAuthUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClassifyDbError.mockReturnValue("db_error");
  });

  describe("resolved — user found by open_id", () => {
    it("returns the user and resolved auth when open_id lookup succeeds", async () => {
      const user = makeUser({ role: "admin" });
      mockGetByOpenId.mockResolvedValue(user);

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: user.open_id!, email: user.email! },
        []
      );

      expect(result.user).toBe(user);
      expect(result.auth.auth_status).toBe("authenticated_profile_resolved");
      expect(result.auth.profile_resolution_status).toBe("resolved");
      expect(result.auth.supabase_user_id).toBe(user.open_id);
      expect(mockGetByOpenId).toHaveBeenCalledWith(user.open_id);
      expect(mockGetByEmail).not.toHaveBeenCalled();
    });

    it("hydrates numeric user.id from the DB row, not Supabase UUID", async () => {
      const user = makeUser({ id: 42 });
      mockGetByOpenId.mockResolvedValue(user);

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: user.open_id!, email: user.email! },
        []
      );

      expect(result.user!.id).toBe(42);
    });
  });

  describe("missed — open_id present but no matching row", () => {
    it("returns null user and unresolved auth with status missed", async () => {
      mockGetByOpenId.mockResolvedValue(null);

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: "186ad6af-4528-4153-a466-5e3ee1a5165a", email: "test@example.com" },
        []
      );

      expect(result.user).toBeNull();
      expect(result.auth.auth_status).toBe("authenticated_profile_unresolved");
      expect(result.auth.profile_resolution_status).toBe("missed");
      expect(result.auth.profile_resolution_error).toBeNull();
      expect(mockGetByEmail).not.toHaveBeenCalled();
    });
  });

  describe("email fallback — Supabase id absent", () => {
    it("uses email lookup when Supabase id is absent", async () => {
      const user = makeUser();
      mockGetByEmail.mockResolvedValue(user);

      const result = await resolveProfileFromSupabaseAuthUser(
        { email: "test@example.com" },
        []
      );

      expect(result.user).toBe(user);
      expect(result.auth.profile_resolution_status).toBe("resolved");
      expect(mockGetByOpenId).not.toHaveBeenCalled();
      expect(mockGetByEmail).toHaveBeenCalledWith("test@example.com");
    });

    it("does NOT fall back to email after an open_id miss", async () => {
      mockGetByOpenId.mockResolvedValue(null);

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: "some-uuid", email: "test@example.com" },
        []
      );

      expect(result.user).toBeNull();
      expect(result.auth.profile_resolution_status).toBe("missed");
      expect(mockGetByEmail).not.toHaveBeenCalled();
    });
  });

  describe("timed_out — DB timeout errors", () => {
    it("returns timed_out status for pool_acquire_timeout", async () => {
      const err = new DbTimeoutDiagnosticError("pool_acquire_timeout", "pool acquire timed out after 1000ms", 1000);
      mockGetByOpenId.mockRejectedValue(err);
      mockClassifyDbError.mockReturnValue("pool_acquire_timeout");

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: "some-uuid", email: "test@example.com" },
        []
      );

      expect(result.user).toBeNull();
      expect(result.auth.profile_resolution_status).toBe("timed_out");
      expect(result.auth.profile_resolution_error).toBeTruthy();
    });

    it("returns timed_out status for query_timeout", async () => {
      const err = new DbTimeoutDiagnosticError("query_timeout", "query timed out after 2500ms", 2500);
      mockGetByOpenId.mockRejectedValue(err);
      mockClassifyDbError.mockReturnValue("query_timeout");

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: "some-uuid", email: "test@example.com" },
        []
      );

      expect(result.user).toBeNull();
      expect(result.auth.profile_resolution_status).toBe("timed_out");
      expect(result.auth.auth_status).toBe("authenticated_profile_unresolved");
    });
  });

  describe("threw — unexpected DB errors", () => {
    it("returns threw status and error detail on unexpected errors", async () => {
      const err = new Error("connection refused");
      mockGetByOpenId.mockRejectedValue(err);
      mockClassifyDbError.mockReturnValue("db_error");

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: "some-uuid", email: "test@example.com" },
        []
      );

      expect(result.user).toBeNull();
      expect(result.auth.profile_resolution_status).toBe("threw");
      expect(result.auth.profile_resolution_error).toBe("connection refused");
      expect(result.auth.auth_status).toBe("authenticated_profile_unresolved");
    });

    it("never grants access on error — user is always null", async () => {
      mockGetByOpenId.mockRejectedValue(new Error("unexpected"));
      mockClassifyDbError.mockReturnValue("db_error");

      const result = await resolveProfileFromSupabaseAuthUser(
        { id: "some-uuid", email: "test@example.com" },
        []
      );

      expect(result.user).toBeNull();
    });
  });

  describe("phase tracking", () => {
    it("appends a profile_lookup phase entry to phases array", async () => {
      mockGetByOpenId.mockResolvedValue(makeUser());
      const phases: any[] = [];

      await resolveProfileFromSupabaseAuthUser({ id: "some-uuid" }, phases);

      expect(phases).toHaveLength(1);
      expect(phases[0].phase).toBe("profile_lookup");
      expect(phases[0].status).toBe("completed");
    });

    it("marks phase as failed when the lookup throws", async () => {
      mockGetByOpenId.mockRejectedValue(new Error("db down"));
      mockClassifyDbError.mockReturnValue("db_error");
      const phases: any[] = [];

      await resolveProfileFromSupabaseAuthUser({ id: "some-uuid" }, phases);

      expect(phases[0].status).toBe("failed");
    });
  });
});

describe("invite gate request-scoped context handoff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __testing.clearSupabaseAuthUserCache();
    vi.stubEnv("LIGHTHOUSE_INVITE_ONLY", "true");
    vi.stubEnv("LIGHTHOUSE_INVITE_ONLY_ROLES", "admin");
    vi.stubEnv("LIGHTHOUSE_SUPABASE_URL", "https://example.invalid");
    vi.stubEnv("LIGHTHOUSE_SUPABASE_SERVICE_ROLE_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ id: makeUser().open_id, email: makeUser().email }),
    })));
    mockGetByOpenId.mockResolvedValue(makeUser({ role: "admin" }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    __testing.clearSupabaseAuthUserCache();
  });

  function request(path = "/api/trpc/auth.me,cases.list") {
    const req = { originalUrl: path, method: "GET", headers: {
      authorization: "Bearer test-session",
    } } as any;
    const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() } as any;
    res.status.mockReturnValue(res);
    return { req, res, next: vi.fn() };
  }

  it("resolves an admitted request once across the gate and tRPC adapter", async () => {
    const { req, res, next } = request();
    await invite_only_gate(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    const ctx = await createContext({ req, res });
    expect(ctx.user?.role).toBe("admin");
    expect(ctx.auth.auth_status).toBe("authenticated_profile_resolved");
    expect(mockGetByOpenId).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    // Handoff is single-use, not a general cache of authorization decisions.
    await createContext({ req, res });
    expect(mockGetByOpenId).toHaveBeenCalledTimes(2);
  });

  it("rechecks profile roles on a different request, even with the same token", async () => {
    const first = request();
    await invite_only_gate(first.req, first.res, first.next);
    expect(first.next).toHaveBeenCalledTimes(1);
    mockGetByOpenId.mockResolvedValue(makeUser({ role: "user" }));
    const second = request();
    await invite_only_gate(second.req, second.res, second.next);
    expect(second.next).not.toHaveBeenCalled();
    expect(second.res.status).toHaveBeenCalledWith(403);
    expect(mockGetByOpenId).toHaveBeenCalledTimes(2);
    const downstream = await createContext(second);
    expect(downstream.user?.role).toBe("user");
    expect(mockGetByOpenId).toHaveBeenCalledTimes(3);
  });

  it("does not transfer an admitted context to another response", async () => {
    const { req, res, next } = request();
    await invite_only_gate(req, res, next);
    mockGetByOpenId.mockResolvedValue(makeUser({ role: "user" }));
    const other = request();
    const ctx = await createContext({ req, res: other.res });
    expect(ctx.user?.role).toBe("user");
    expect(mockGetByOpenId).toHaveBeenCalledTimes(2);
  });

  it("keeps open onboarding and unauthenticated rejection unchanged", async () => {
    const open = request("/api/trpc/auth.me");
    await invite_only_gate(open.req, open.res, open.next);
    expect(open.next).toHaveBeenCalledTimes(1);
    expect(mockGetByOpenId).not.toHaveBeenCalled();
    const denied = request();
    denied.req.headers = {};
    await invite_only_gate(denied.req, denied.res, denied.next);
    expect(denied.next).not.toHaveBeenCalled();
    expect(denied.res.status).toHaveBeenCalledWith(401);
  });
});
