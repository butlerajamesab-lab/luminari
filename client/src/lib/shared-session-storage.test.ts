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
function fake_jar(max_cookie_length = Infinity, refuse_name: (name: string) => boolean = () => false): CookieJar & { cookies: Map<string, string>; writes: string[] } {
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
      // Like a browser: an oversized cookie is dropped without an error.
      else if (pair.length <= max_cookie_length && !refuse_name(name)) cookies.set(name, value);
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

describe("review findings on #954 (non-ASCII sessions, stale localStorage)", () => {
  it("sizes chunks by encoded length, so non-ASCII text stays under the cookie limit", () => {
    const value = JSON.stringify({ user: { name: "Zoë ".repeat(900) + "🌲".repeat(500) } });
    const chunks = split_into_chunks(value);
    expect(chunks.join("")).toBe(value);
    for (const chunk of chunks) {
      expect(encodeURIComponent(chunk).length).toBeLessThanOrEqual(COOKIE_CHUNK_SIZE);
      expect(decodeURIComponent(encodeURIComponent(chunk))).toBe(chunk);
    }
  });

  it("a non-ASCII session survives a browser that drops cookies over 4 KB", () => {
    const jar = fake_jar(4096);
    const local = memory_storage();
    const storage = create_shared_cookie_storage(DOMAIN, jar, local);
    const value = JSON.stringify({ access_token: "t", user: { name: "Ñandú ".repeat(1200) } });
    storage.setItem(KEY, value);
    expect(storage.getItem(KEY)).toBe(value);
    expect(local.data.has(KEY)).toBe(false);
  });

  it("if the browser still refuses the cookie, the session is kept in localStorage instead of lost", () => {
    const jar = fake_jar(10);
    const local = memory_storage();
    const storage = create_shared_cookie_storage(DOMAIN, jar, local);
    storage.setItem(KEY, "a-session-value-longer-than-the-limit");
    expect(local.data.get(KEY)).toBe("a-session-value-longer-than-the-limit");
    expect(jar.cookies.size).toBe(0);
    expect(storage.getItem(KEY)).toBe("a-session-value-longer-than-the-limit");
  });

  it("a carry-over the browser only half accepts leaves no partial cookie, so the full session is kept", () => {
    // The browser accepts the first chunk and refuses the second.
    const jar = fake_jar(Infinity, (name) => name === `${KEY}.1`);
    const value = "x".repeat(COOKIE_CHUNK_SIZE + 10);
    const local = memory_storage({ [KEY]: value });
    const storage = create_shared_cookie_storage(DOMAIN, jar, local);
    expect(storage.getItem(KEY)).toBe(value);
    expect(jar.cookies.size).toBe(0);
    expect(storage.getItem(KEY)).toBe(value);
    expect(local.data.get(KEY)).toBe(value);
  });

  it("an old localStorage copy is removed once the shared cookie exists, so sign-out elsewhere sticks", () => {
    const jar = fake_jar();
    const local = memory_storage({ [KEY]: "old-account-session" });
    const storage = create_shared_cookie_storage(DOMAIN, jar, local);
    jar.write(`${KEY}.0=${encodeURIComponent("current-session")}; Domain=.${DOMAIN}; Path=/; Max-Age=60; SameSite=Lax; Secure`);
    expect(storage.getItem(KEY)).toBe("current-session");
    expect(local.data.has(KEY)).toBe(false);
    // Signed out on another Luminari site: the shared cookie is cleared.
    jar.write(`${KEY}.0=; Domain=.${DOMAIN}; Path=/; Max-Age=0; SameSite=Lax; Secure`);
    expect(storage.getItem(KEY)).toBeNull();
  });
});

