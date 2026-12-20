import { describe, expect, it } from "vitest";
import {
  admitted_roles,
  gate_enabled,
  is_loopback_worker_request,
  signin_required_enabled,
} from "./invite-only-gate";

// Login plan step 3: any signed-in account gets in; the invite-only switch stays stricter.
describe("Lighthouse front door (LIGHTHOUSE_REQUIRE_SIGNIN)", () => {
  it("is off unless the env is exactly true", () => {
    expect(signin_required_enabled({})).toBe(false);
    expect(signin_required_enabled({ LIGHTHOUSE_REQUIRE_SIGNIN: "1" })).toBe(false);
    expect(signin_required_enabled({ LIGHTHOUSE_REQUIRE_SIGNIN: "true" })).toBe(true);
    expect(gate_enabled({})).toBe(false);
    expect(gate_enabled({ LIGHTHOUSE_REQUIRE_SIGNIN: "true" })).toBe(true);
    expect(gate_enabled({ LIGHTHOUSE_INVITE_ONLY: "true" })).toBe(true);
  });

  it("admits any role on its own, but the invite-only list wins when both are on", () => {
    expect(admitted_roles({ LIGHTHOUSE_REQUIRE_SIGNIN: "true" })).toBeNull();
    expect([...admitted_roles({ LIGHTHOUSE_REQUIRE_SIGNIN: "true", LIGHTHOUSE_INVITE_ONLY: "true" })!])
      .toEqual(["admin"]);
  });

  it("lets Lighthouse's own workers through only on a direct loopback connection", () => {
    // Real calls: server/docket-state-cache-warmer.ts and server/prism-rosetta-worker.ts.
    expect(is_loopback_worker_request("GET", "/api/docket/cache-status", "127.0.0.1", undefined)).toBe(true);
    expect(is_loopback_worker_request("POST", "/api/docket/warm-state", "::ffff:127.0.0.1", undefined)).toBe(true);
    expect(is_loopback_worker_request("GET", "/api/docket/bill/2087582", "::1", undefined)).toBe(true);
  });

  it("refuses the same paths from the internet, through a proxy, or with another method or path", () => {
    expect(is_loopback_worker_request("GET", "/api/docket/cache-status", "10.204.3.7", undefined)).toBe(false);
    expect(is_loopback_worker_request("GET", "/api/docket/cache-status", "127.0.0.1", "203.0.113.9")).toBe(false);
    expect(is_loopback_worker_request("GET", "/api/docket/cache-status", undefined, undefined)).toBe(false);
    expect(is_loopback_worker_request("POST", "/api/docket/cache-status", "127.0.0.1", undefined)).toBe(false);
    expect(is_loopback_worker_request("GET", "/api/docket/bill/1/../../trpc/x", "127.0.0.1", undefined)).toBe(false);
    expect(is_loopback_worker_request("GET", "/api/trpc/lighthouse.anything", "127.0.0.1", undefined)).toBe(false);
  });
});
