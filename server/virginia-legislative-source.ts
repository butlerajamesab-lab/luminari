/**
 * Virginia print identity.
 *
 * Since the 2027 session the Docket stores Virginia prints as Legislative
 * Information System (LIS) app pages:
 *   https://lis.virginia.gov/bill-details/20271/HB80/text/HB80E
 * That page is a JavaScript application shell ("You need to enable
 * JavaScript to run this app", about 2.5 KB); the bill text never comes with
 * it, so every Virginia print failed as docket_html_text_incomplete. Rosetta
 * has never held a lis.virginia.gov print (live check 2026-12-19: 8,652
 * Virginia versions held).
 *
 * The page loads the text from LIS's own public service, which the site calls
 * with a client key published in its own JavaScript bundle. Alexander decided
 * 2026-12-19 (card): read that key from lis.virginia.gov at run time, never
 * store it. The service names each print's official files, published as
 * static documents on lis.blob.core.windows.net (no key). This module returns
 * the official HTML file for the exact print the URL names.
 *
 * Identity checks, each fail-closed:
 *  - the service's print code equals the URL's print code, one text id;
 *  - the chosen file's "<year> SESSION" header equals the URL's session year
 *    (a carried-over print is published once per session, byte-identical
 *    apart from that header);
 *  - the file names the URL's bill ("HOUSE BILL NO. 80" for HB80).
 */

export const VIRGINIA_LIS_HOST = "lis.virginia.gov";
export const VIRGINIA_FILE_HOST = "lis.blob.core.windows.net";

const CHAMBER_TITLES: Record<string, string[]> = {
  HB: ["HOUSE BILL"],
  SB: ["SENATE BILL"],
  HJ: ["HOUSE JOINT RESOLUTION"],
  SJ: ["SENATE JOINT RESOLUTION"],
  HR: ["HOUSE RESOLUTION"],
  SR: ["SENATE RESOLUTION"],
};

export type virginia_print = {
  session_code: string;
  session_year: string;
  bill_number: string;
  bill_prefix: string;
  bill_digits: string;
  document_code: string;
};

export type virginia_fetch = (
  url: string,
  headers?: Record<string, string>,
) => Promise<{ status: number; bytes: Buffer; content_type: string | null }>;

/** Returns the print the stored URL names, or null if it is not an LIS print page. */
export function virginia_print_from_source_url(source_url: string): virginia_print | null {
  let parsed: URL;
  try {
    parsed = new URL(source_url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== VIRGINIA_LIS_HOST) {
    return null;
  }
  const match = /^\/bill-details\/(\d{5})\/([A-Z]{2})(\d{1,5})\/text\/([A-Z0-9]{3,20})\/?$/i.exec(
    parsed.pathname,
  );
  if (!match) return null;
  const bill_prefix = match[2].toUpperCase();
  if (!CHAMBER_TITLES[bill_prefix]) return null;
  const bill_digits = String(Number(match[3]));
  const bill_number = `${bill_prefix}${bill_digits}`;
  const document_code = match[4].toUpperCase();
  // A print is named by its bill (HB80E) or, once signed, by its chapter (CHAP0171).
  if (!document_code.startsWith(bill_number) && !/^CHAP\d{4}$/.test(document_code)) return null;
  return {
    session_code: match[1],
    session_year: match[1].slice(0, 4),
    bill_number,
    bill_prefix,
    bill_digits,
    document_code,
  };
}

/** Finds the public client key in the LIS site's own JavaScript bundle. */
export function virginia_client_key_from_bundle(bundle: string): string {
  const keys = new Set(
    Array.from(bundle.matchAll(/WebAPIKey\s*[:=]\s*"([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})"/gi))
      .map(match => match[1].toUpperCase()),
  );
  if (keys.size !== 1) throw new Error("virginia_client_key_not_unique");
  return Array.from(keys)[0];
}

export function virginia_main_bundle_path(index_html: string): string {
  const paths = Array.from(
    index_html.matchAll(/<script[^>]+src="(\/static\/js\/main\.[0-9a-f]+\.chunk\.js)"/gi),
  ).map(match => match[1]);
  if (paths.length !== 1) throw new Error("virginia_site_bundle_not_found");
  return paths[0];
}

/** "<year> SESSION" header and bill title of an official LIS print file. */
export function virginia_file_identity(html: string): { session_year: string | null; names_bill: (print: virginia_print) => boolean } {
  const head = html.slice(0, 6000).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").toUpperCase();
  // Printed prints open with "<year> SESSION"; a committee's offered
  // substitute opens with "OFFERED FOR CONSIDERATION m/d/yyyy" instead.
  const session = /^\s*(\d{4}) (?:SPECIAL )?SESSION\b/.exec(head)
    ?? /^\s*OFFERED FOR CONSIDERATION \d{1,2}\/\d{1,2}\/(\d{4})\b/.exec(head)
    // A signed chapter opens with "CHAPTER 171" and carries "Approved April 6, 2026".
    ?? (/^\s*CHAPTER \d+\b/.test(head)
      ? /\bAPPROVED [A-Z]+ \d{1,2}, (\d{4})\b/.exec(head)
      : null);
  return {
    session_year: session?.[1] ?? null,
    // Bills and substitutes name "HOUSE BILL NO. 80"; an enrolled act names
    // its bill in brackets, "[H 807]".
    names_bill: print =>
      CHAMBER_TITLES[print.bill_prefix].some(title =>
        new RegExp(`\\b${title} NO\\. ${print.bill_digits}\\b`).test(head))
      || new RegExp(`\\[${print.bill_prefix[0]} ${print.bill_digits}\\]`).test(head),
  };
}

type text_list_row = { DocumentCode?: unknown; LegislationTextID?: unknown };
type text_file_row = { FileURL?: unknown };

function file_urls(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map(row => String((row as text_file_row)?.FileURL ?? ""))
    .filter(url => {
      try {
        const parsed = new URL(url);
        return parsed.protocol === "https:"
          && parsed.hostname === VIRGINIA_FILE_HOST
          && /^\/files\/\d+\.HTML$/i.test(parsed.pathname);
      } catch {
        return false;
      }
    });
}

async function json_from(fetcher: virginia_fetch, url: string, key: string): Promise<any> {
  const response = await fetcher(url, { WebAPIKey: key, accept: "application/json" });
  if (response.status === 204) throw new Error("virginia_print_not_listed");
  if (response.status !== 200) throw new Error(`virginia_service_failed:${response.status}`);
  try {
    return JSON.parse(response.bytes.toString("utf8"));
  } catch {
    throw new Error("virginia_service_not_json");
  }
}

/**
 * Holds the site's public client key in this process's memory for a short
 * time, so a run of prints reads the ~3 MB site bundle once, not once per
 * print. Never written anywhere; a refused key is dropped and read again.
 */
export type virginia_key_cache = {
  ttl_ms: number;
  now: () => number;
  entry: { key: string; read_at_ms: number } | null;
};

export function create_virginia_key_cache(ttl_ms = 15 * 60 * 1000, now: () => number = Date.now): virginia_key_cache {
  return { ttl_ms, now, entry: null };
}

async function read_virginia_client_key(fetcher: virginia_fetch): Promise<string> {
  const base = `https://${VIRGINIA_LIS_HOST}`;
  const index = await fetcher(`${base}/`);
  if (index.status !== 200) throw new Error(`virginia_site_failed:${index.status}`);
  const bundle = await fetcher(`${base}${virginia_main_bundle_path(index.bytes.toString("utf8"))}`);
  if (bundle.status !== 200) throw new Error(`virginia_site_failed:${bundle.status}`);
  return virginia_client_key_from_bundle(bundle.bytes.toString("utf8"));
}

function key_refused(error: unknown): boolean {
  return error instanceof Error && /^virginia_service_failed:(401|403)$/.test(error.message);
}

export async function fetch_virginia_official_print(
  print: virginia_print,
  fetcher: virginia_fetch,
  cache: virginia_key_cache | null = null,
): Promise<{ source_url: string; bytes: Buffer; content_type: string | null; legislation_text_id: number }> {
  const entry = cache?.entry;
  if (cache && entry && cache.now() - entry.read_at_ms < cache.ttl_ms) {
    try {
      return await fetch_with_key(print, fetcher, entry.key);
    } catch (error) {
      if (!key_refused(error)) throw error;
      cache.entry = null;
    }
  }
  const key = await read_virginia_client_key(fetcher);
  if (cache) cache.entry = { key, read_at_ms: cache.now() };
  return fetch_with_key(print, fetcher, key);
}

async function fetch_with_key(
  print: virginia_print,
  fetcher: virginia_fetch,
  key: string,
): Promise<{ source_url: string; bytes: Buffer; content_type: string | null; legislation_text_id: number }> {
  const base = `https://${VIRGINIA_LIS_HOST}`;

  const list = await json_from(
    fetcher,
    `${base}/LegislationText/api/getlegislationtextlistasync/?legislationNumber=${encodeURIComponent(print.bill_number)}&sessionCode=${print.session_code}`,
    key,
  );
  const rows: text_list_row[] = Array.isArray(list?.LegislationTextList) ? list.LegislationTextList : [];
  const ids = new Set(
    rows
      .filter(row => String(row.DocumentCode ?? "").toUpperCase() === print.document_code)
      .map(row => Number(row.LegislationTextID))
      .filter(id => Number.isSafeInteger(id) && id > 0),
  );
  if (ids.size === 0) throw new Error("virginia_print_not_listed");
  if (ids.size > 1) throw new Error("virginia_print_ambiguous");
  const legislation_text_id = Array.from(ids)[0];

  const detail = await json_from(
    fetcher,
    `${base}/LegislationText/api/GetLegislationTextByIDAsync?isPublic=true&legislationTextID=${legislation_text_id}`,
    key,
  );
  const texts: any[] = Array.isArray(detail?.TextsList) ? detail.TextsList : [];
  const urls = new Set<string>();
  for (const text of texts) {
    if (String(text?.DocumentCode ?? "").toUpperCase() !== print.document_code) continue;
    if (Number(text?.LegislationTextID) !== legislation_text_id) continue;
    for (const url of file_urls(text?.HTMLFile)) urls.add(url);
  }
  if (urls.size === 0) throw new Error("virginia_print_file_missing");

  const matches: { source_url: string; bytes: Buffer; content_type: string | null }[] = [];
  const fetched: { source_url: string; bytes: Buffer; content_type: string | null; names_bill: boolean }[] = [];
  for (const url of Array.from(urls).sort()) {
    const file = await fetcher(url);
    if (file.status !== 200) throw new Error(`virginia_print_file_failed:${file.status}`);
    const identity = virginia_file_identity(file.bytes.toString("utf8"));
    fetched.push({ source_url: url, bytes: file.bytes, content_type: file.content_type, names_bill: identity.names_bill(print) });
    if (identity.session_year !== print.session_year) continue;
    if (!identity.names_bill(print)) throw new Error("virginia_print_names_other_bill");
    matches.push({ source_url: url, bytes: file.bytes, content_type: file.content_type });
  }
  if (matches.length === 0) {
    // A print offered in an earlier session and listed under the carried-over
    // session names only its own year. Accept it only when every file is the
    // same bytes and names this bill: then there is nothing to choose between.
    const same = new Set(fetched.map(file => file.bytes.toString("base64"))).size === 1;
    if (same && fetched.every(file => file.names_bill)) {
      const { names_bill: _named, ...file } = fetched[0];
      return { ...file, legislation_text_id };
    }
    throw new Error("virginia_print_session_unmatched");
  }
  const distinct = new Set(matches.map(match => match.bytes.toString("base64")));
  if (distinct.size > 1) throw new Error("virginia_print_session_ambiguous");
  return { ...matches[0], legislation_text_id };
}
