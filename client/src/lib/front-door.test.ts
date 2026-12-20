import { describe, expect, it } from "vitest";
import { front_door_enabled, front_door_redirect, is_front_door_open_page } from "./front-door";

const on = { VITE_LIGHTHOUSE_REQUIRE_SIGNIN: "true" };
const login = () => "/login?interactive=1&redirect=%2Fdocket";

describe("Lighthouse front door (client)", () => {
  it("is off unless the build sets exactly true", () => {
    expect(front_door_enabled({})).toBe(false);
    expect(front_door_enabled({ VITE_LIGHTHOUSE_REQUIRE_SIGNIN: "1" })).toBe(false);
    expect(front_door_enabled(on)).toBe(true);
  });

  it("keeps only sign-in and invite pages open", () => {
    expect(is_front_door_open_page("/login")).toBe(true);
    expect(is_front_door_open_page("/invite/abc123")).toBe(true);
    expect(is_front_door_open_page("/")).toBe(false);
    expect(is_front_door_open_page("/docket")).toBe(false);
    expect(is_front_door_open_page("/civic-genome/bills")).toBe(false);
    expect(is_front_door_open_page("/loginx")).toBe(false);
  });

  it("sends a signed-out visitor to sign in, and lets a signed-in one load", async () => {
    expect(await front_door_redirect(on, "/docket", async () => false, login)).toBe(login());
    expect(await front_door_redirect(on, "/docket", async () => true, login)).toBeNull();
    expect(await front_door_redirect(on, "/login", async () => false, login)).toBeNull();
  });

  it("treats a failed session check as signed out, and does nothing when off", async () => {
    expect(await front_door_redirect(on, "/", async () => { throw new Error("timeout"); }, login)).toBe(login());
    expect(await front_door_redirect({}, "/", async () => false, login)).toBeNull();
  });
});
