/**
 * Shared Luminari sign-in (login plan, step 2; decided by Alexander 2026-12-08).
 *
 * Supabase keeps the signed-in session in browser storage. localStorage is
 * per-origin, so the other Luminari sites (rosetta., kaleidoscope., prism.,
 * atlas.) can never see a Lighthouse sign-in. When
 * VITE_LUMINARI_SHARED_SESSION_DOMAIN is set (for example
 * "columbiacitycustomllc.com") and the page is served under that domain,
 * this adapter keeps the session in cookies scoped to the whole domain, so
 * each site's server can check the same sign-in with Lighthouse's Supabase.
 *
 * Off (unset, or a host outside the domain) = plain localStorage, exactly
 * the behaviour before this change. That is the way back.
 */

export type SyncStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

// Browsers cap one cookie at about 4 KB; a Supabase session (two tokens
// plus the user record) can be larger, so values are split into chunks.
export const COOKIE_CHUNK_SIZE = 3000;
const MAX_CHUNKS = 10;
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export function shared_domain_for(hostname: string, configured: string | undefined): string | null {
  const domain = configured?.trim().toLowerCase().replace(/^\./, "");
  if (!domain) return null;
  const host = hostname.toLowerCase();
  if (host === domain || host.endsWith(`.${domain}`)) return domain;
  return null;
}

// Chunks are sized by their *encoded* length (what the cookie actually
// holds), so a name or note with accents, emoji or other non-ASCII text can't
// push one cookie past the browser's limit. A chunk never splits a character,
// so each chunk decodes on its own (Kaleidoscope decodes chunk by chunk).
export function split_into_chunks(value: string, size = COOKIE_CHUNK_SIZE): string[] {
  const chunks: string[] = [];
  let current = "";
  let current_encoded_length = 0;
  for (const character of value) {
    const encoded_length = encodeURIComponent(character).length;
    if (current_encoded_length + encoded_length > size && current !== "") {
      chunks.push(current);
      current = "";
      current_encoded_length = 0;
    }
    current += character;
    current_encoded_length += encoded_length;
  }
  if (current !== "" || chunks.length === 0) chunks.push(current);
  return chunks;
}

function parse_cookie_header(header: string): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    const raw = part.slice(separator + 1).trim();
    try {
      cookies.set(name, decodeURIComponent(raw));
    } catch {
      // A malformed cookie is ignored, never trusted.
    }
  }
  return cookies;
}

export type CookieJar = {
  read(): string;
  write(cookie: string): void;
};

export function create_shared_cookie_storage(domain: string, jar: CookieJar, fallback: SyncStorage | null): SyncStorage {
  const attributes = (max_age: number) =>
    `Domain=.${domain}; Path=/; Max-Age=${max_age}; SameSite=Lax; Secure`;

  const chunk_name = (key: string, index: number) => `${key}.${index}`;

  const clear_cookies = (key: string) => {
    const cookies = parse_cookie_header(jar.read());
    for (let index = 0; index < MAX_CHUNKS; index += 1) {
      if (cookies.has(chunk_name(key, index))) {
        jar.write(`${chunk_name(key, index)}=; ${attributes(0)}`);
      }
    }
  };

  const read_cookies = (key: string): string | null => {
    const cookies = parse_cookie_header(jar.read());
    if (!cookies.has(chunk_name(key, 0))) return null;
    let value = "";
    for (let index = 0; index < MAX_CHUNKS; index += 1) {
      const chunk = cookies.get(chunk_name(key, index));
      if (chunk === undefined) break;
      value += chunk;
    }
    return value;
  };

  const write_cookies = (key: string, value: string) => {
    const chunks = split_into_chunks(value);
    if (chunks.length > MAX_CHUNKS) {
      throw new Error("shared_session_too_large");
    }
    clear_cookies(key);
    chunks.forEach((chunk, index) => {
      jar.write(`${chunk_name(key, index)}=${encodeURIComponent(chunk)}; ${attributes(SESSION_MAX_AGE_SECONDS)}`);
    });
  };

  // A browser can refuse a cookie without saying so. Only drop the
  // localStorage copy once the shared cookie reads back exactly. If it does
  // not, clear whatever chunks did land: a partial cookie would later be read
  // as the session and the complete localStorage copy thrown away.
  const write_verified = (key: string, value: string): boolean => {
    write_cookies(key, value);
    if (read_cookies(key) === value) return true;
    clear_cookies(key);
    return false;
  };

  return {
    getItem(key) {
      const shared = read_cookies(key);
      if (shared !== null) {
        // The shared cookie is the sign-in. An older localStorage copy must
        // not linger: after a sign-out elsewhere clears the cookie, it would
        // otherwise be carried back in and sign someone in again.
        fallback?.removeItem(key);
        return shared;
      }
      // One-time carry-over: a session signed in before this change lives in
      // localStorage. Move it into the shared cookie so nobody is signed out.
      const local = fallback?.getItem(key) ?? null;
      if (local !== null && write_verified(key, local)) {
        fallback?.removeItem(key);
      }
      return local;
    },
    setItem(key, value) {
      if (write_verified(key, value)) {
        fallback?.removeItem(key);
      } else {
        // The browser refused the cookie: keep this site signed in through
        // localStorage rather than losing the session.
        fallback?.setItem(key, value);
      }
    },
    removeItem(key) {
      clear_cookies(key);
      fallback?.removeItem(key);
    },
  };
}

export function choose_session_storage(): SyncStorage | undefined {
  if (typeof window === "undefined" || typeof document === "undefined") return undefined;
  const domain = shared_domain_for(
    window.location.hostname,
    import.meta.env.VITE_LUMINARI_SHARED_SESSION_DOMAIN as string | undefined,
  );
  if (!domain) return undefined; // Supabase default: localStorage.
  return create_shared_cookie_storage(
    domain,
    { read: () => document.cookie, write: (cookie) => { document.cookie = cookie; } },
    window.localStorage,
  );
}

/**
 * Where to send someone after signing in when another Luminari site sent
 * them here. Only https addresses under the shared domain are accepted;
 * anything else is ignored, so this can't be used to bounce people to
 * an outside site.
 */
export function safe_return_to(raw: string | null, configured: string | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  return shared_domain_for(url.hostname, configured) ? url.href : null;
}
