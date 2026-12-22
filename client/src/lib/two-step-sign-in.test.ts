import { describe, expect, it, vi } from "vitest";
import {
  normalize_code,
  read_return_path,
  read_two_step_state,
  remove_authenticator,
  start_enrollment,
  two_step_error_message,
  two_step_sign_in_enabled,
  two_step_sign_in_url,
  verify_code,
  type two_step_auth,
} from "./two-step-sign-in";

const factor = (id: string, status: "verified" | "unverified", factor_type = "totp") => ({
  id, status, factor_type, friendly_name: id, created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-22T00:00:00Z",
});

function auth_with(options: { signed_in?: boolean; level?: "aal1" | "aal2"; factors?: ReturnType<typeof factor>[] }) {
  const all = options.factors ?? [];
  const mfa = {
    listFactors: vi.fn(async () => ({
      data: { all, totp: all.filter((f) => f.factor_type === "totp" && f.status === "verified"), phone: [], webauthn: [] }, error: null,
    })),
    getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: options.level ?? "aal1" }, error: null })),
    enroll: vi.fn(async () => ({ data: { id: "new", totp: { qr_code: "data:qr", secret: "KEY", uri: "" } }, error: null })),
    unenroll: vi.fn(async (_input: { factorId: string }) => ({ data: {}, error: null as unknown })),
    challengeAndVerify: vi.fn(async () => ({ data: {}, error: null as unknown })),
  };
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: options.signed_in === false ? null : {} }, error: null })),
    refreshSession: vi.fn(async () => ({ data: {}, error: null })),
    mfa,
  };
  return { auth: auth as unknown as two_step_auth, mfa, refresh: auth.refreshSession };
}

describe("two-step sign-in", () => {
  it("is off unless the switch is exactly true", () => {
    expect(two_step_sign_in_enabled({})).toBe(false);
    expect(two_step_sign_in_enabled({ VITE_LIGHTHOUSE_TWO_STEP_SIGNIN: "1" })).toBe(false);
    expect(two_step_sign_in_enabled({ VITE_LIGHTHOUSE_TWO_STEP_SIGNIN: "true" })).toBe(true);
  });

  it("returns only to pages on this site", () => {
    const back = (path: string) => read_return_path(two_step_sign_in_url(path).split("?")[1]);
    expect(back("/recognition-atlas?tab=review#top")).toBe("/recognition-atlas?tab=review#top");
    for (const bad of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example", "https://evil.example", "javascript:alert(1)", "/two-step-sign-in"]) {
      expect(back(bad), bad).toBeNull();
    }
    expect(read_return_path("")).toBeNull();
  });

  it("reads where the account stands", async () => {
    const status = async (options: Parameters<typeof auth_with>[0]) => (await read_two_step_state(auth_with(options).auth)).status;
    expect(await status({ signed_in: false })).toBe("signed_out");
    expect(await status({})).toBe("needs_setup");
    expect(await status({ factors: [factor("a", "unverified")] })).toBe("needs_setup");
    expect(await status({ factors: [factor("a", "verified")] })).toBe("needs_code");
    expect(await status({ factors: [factor("a", "verified")], level: "aal2" })).toBe("verified");
    // A leftover aal2 token with no authenticator behind it is not treated as verified.
    expect(await status({ level: "aal2" })).toBe("needs_setup");
  });

  it("clears only unfinished setups before starting a new one", async () => {
    const { auth, mfa } = auth_with({ factors: [factor("kept", "verified"), factor("stale", "unverified"), factor("phone", "unverified", "phone")] });
    expect(await start_enrollment(auth, " Backup ")).toEqual({ factor_id: "new", qr_code: "data:qr", setup_key: "KEY" });
    expect(mfa.unenroll.mock.calls).toEqual([[{ factorId: "stale" }]]);
    expect(mfa.enroll).toHaveBeenCalledWith(expect.objectContaining({ factorType: "totp", friendlyName: "Backup" }));
  });

  it("drops the session back to one step after a removal, and not when removal is refused", async () => {
    const allowed = auth_with({});
    await remove_authenticator(allowed.auth, "a");
    expect(allowed.refresh).toHaveBeenCalledOnce();
    const refused = auth_with({});
    refused.mfa.unenroll.mockResolvedValue({ data: {}, error: { code: "insufficient_aal" } });
    await expect(remove_authenticator(refused.auth, "a")).rejects.toEqual({ code: "insufficient_aal" });
    expect(refused.refresh).not.toHaveBeenCalled();
  });

  it("surfaces a refused code", async () => {
    const { auth, mfa } = auth_with({});
    mfa.challengeAndVerify.mockResolvedValue({ data: {}, error: { code: "mfa_verification_failed" } });
    await expect(verify_code(auth, "a", "000000")).rejects.toEqual({ code: "mfa_verification_failed" });
    expect(two_step_error_message({ code: "mfa_verification_failed" })).toContain("didn't match");
    expect(two_step_error_message({ code: "constructor" })).toContain("couldn't reach");
  });

  it("keeps six digits of whatever is typed or pasted", () => {
    expect(normalize_code(" 123 456 789")).toBe("123456");
  });
});
