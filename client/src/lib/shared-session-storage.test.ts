import { describe, expect, it } from "vitest";
import {
  COOKIE_CHUNK_SIZE,
  create_shared_cookie_storage,
  safe_return_to,
  shared_domain_for,
  split_into_chunks,
  type CookieJar,
  type SyncStorage,
} from "./shared-session-storage";

// A small stand-in for document.cookie: writes with Max-Age=0 delete.
function fake_jar(): CookieJar & { cookies: Map<string, string>; writes: string[] } {
  const cookies = new Map<string, string>();
  const writes: string[] = [];
  return {
    cookies,
    writes,
    read: () => [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; "),
    write(cookie) {
      writes.push(cookie);
      const [pair] = cookie.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (/Max-Age=0(;|$)/.test(cookie)) cookies.delete(name);
      else cookies.set(name, value);
    },
  };
}

function memory_storage(initial: Record<string, string> = {}): SyncStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const DOMAIN = "columbiacitycustomllc.com";
const KEY = "sb-wepxlinwbjrkqdzkqpar-auth-token";

describe("shared_domain_for", () => {
  it("is off when unset, and off for hosts outside the domain", () => {
    expect(shared_domain_for("lighthouse.columbiacitycustomllc.com", undefined)).toBeNull();
    expect(shared_domain_for("lighthouse.columbiacitycustomllc.com", " ")).toBeNull();
    expect(shared_domain_for("luminari.onrender.com", DOMAIN)).toBeNull();
    expect(shared_domain_for("evilcolumbiacitycustomllc.com", DOMAIN)).toBeNull();
    expect(shared_domain_for("localhost", DOMAIN)).toBeNull();
  });

  it("is on for the domain and its subdomains", () => {
    expect(shared_domain_for("lighthouse.columbiacitycustomllc.com", DOMAIN)).toBe(DOMAIN);
    expect(shared_domain_for("Kaleidoscope.ColumbiaCityCustomLLC.com", `.${DOMAIN}`)).toBe(DOMAIN);
  });
});

describe("shared cookie storage", () => {
  it("writes domain-wide, secure, lax cookies and reads the same value back", () => {
    const jar = fake_jar();
    const storage = create_shared_cookie_storage(DOMAIN, jar, null);
    storage.setItem(KEY, '{"access_token":"a b;c","refresh_token":"r"}');
    expect(jar.writes.at(-1)).toContain(`Domain=.${DOMAIN}; Path=/;`);
    expect(jar.writes.at(-1)).toContain("SameSite=Lax; Secure");
    expect(storage.getItem(KEY)).toBe('{"access_token":"a b;c","refresh_token":"r"}');
  });

  it("splits a large session across chunks and joins it back exactly", () => {
    const jar = fake_jar();
    const storage = create_shared_cookie_storage(DOMAIN, jar, null);
    const large = "x".repeat(COOKIE_CHUNK_SIZE * 2 + 17);
    storage.setItem(KEY, large);
    expect([...jar.cookies.keys()]).toEqual([`${KEY}.0`, `${KEY}.1`, `${KEY}.2`]);
    expect(storage.getItem(KEY)).toBe(large);
  });

  it("leaves no stale chunk behind when a session shrinks", () => {
    const jar = fake_jar();
    const storage = create_shared_cookie_storage(DOMAIN, jar, null);
    storage.setItem(KEY, "y".repeat(COOKIE_CHUNK_SIZE * 3));
    storage.setItem(KEY, "short");
    expect([...jar.cookies.keys()]).toEqual([`${KEY}.0`]);
    expect(storage.getItem(KEY)).toBe("short");
  });

  it("signing out removes every chunk and the old localStorage copy", () => {
    const jar = fake_jar();
    const local = memory_storage({ [KEY]: "old" });
    const storage = create_shared_cookie_storage(DOMAIN, jar, local);
    storage.setItem(KEY, "z".repeat(COOKIE_CHUNK_SIZE + 1));
    storage.removeItem(KEY);
    expect(jar.cookies.size).toBe(0);
    expect(local.data.size).toBe(0);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("carries an existing localStorage sign-in over once, so nobody is signed out", () => {
    const jar = fake_jar();
    const local = memory_storage({ [KEY]: "existing-session" });
    const storage = create_shared_cookie_storage(DOMAIN, jar, local);
    expect(storage.getItem(KEY)).toBe("existing-session");
    expect(local.data.has(KEY)).toBe(false);
    expect(storage.getItem(KEY)).toBe("existing-session");
  });

  it("refuses a session too large to store instead of storing part of it", () => {
    const storage = create_shared_cookie_storage(DOMAIN, fake_jar(), null);
    expect(() => storage.setItem(KEY, "q".repeat(COOKIE_CHUNK_SIZE * 11))).toThrow("shared_session_too_large");
  });

  it("chunks an empty value as one empty chunk", () => {
    expect(split_into_chunks("")).toEqual([""]);
  });
});

describe("safe_return_to", () => {
  it("accepts https addresses under the shared domain", () => {
    expect(safe_return_to("https://kaleidoscope.columbiacitycustomllc.com/app?x=1", DOMAIN))
      .toBe("https://kaleidoscope.columbiacitycustomllc.com/app?x=1");
  });

  it("rejects everything else", () => {
    for (const raw of [
      null,
      "",
      "/relative",
      "http://kaleidoscope.columbiacitycustomllc.com/",
      "https://evil.example/",
      "https://columbiacitycustomllc.com.evil.example/",
      "https://user:pw@kaleidoscope.columbiacitycustomllc.com/",
      "https://kaleidoscope.columbiacitycustomllc.com:8443/",
      "javascript:alert(1)",
    ]) {
      expect(safe_return_to(raw, DOMAIN)).toBeNull();
    }
    expect(safe_return_to("https://kaleidoscope.columbiacitycustomllc.com/", undefined)).toBeNull();
  });
});
