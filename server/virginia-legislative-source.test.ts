import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  create_virginia_key_cache,
  fetch_virginia_official_print,
  virginia_client_key_from_bundle,
  virginia_file_identity,
  virginia_main_bundle_path,
  virginia_print_from_source_url,
  type virginia_fetch,
} from "./virginia-legislative-source";

// Real responses captured 2026-12-19 from lis.virginia.gov and
// lis.blob.core.windows.net (site index, text list, text detail, print files).
const fixture = (name: string) =>
  readFileSync(new URL(`./__fixtures__/virginia/${name}`, import.meta.url));

// The site's bundle is ~3 MB. The test stands in a one-line bundle with a
// placeholder key in the same shape; the real key is read at run time and
// never stored.
const PLACEHOLDER_KEY = "00000000-0000-0000-0000-000000000000";
const BUNDLE = Buffer.from(`var a={API_SERVER:e,WebAPIKey="${PLACEHOLDER_KEY}"};`);

function fake_fetcher(
  routes: Record<string, Buffer | number>,
  seen: { url: string; headers: Record<string, string> }[] = [],
): virginia_fetch {
  return async (url, headers = {}) => {
    seen.push({ url, headers });
    const route = routes[url];
    if (route === undefined) throw new Error(`unrouted:${url}`);
    if (typeof route === "number") return { status: route, bytes: Buffer.alloc(0), content_type: null };
    return { status: 200, bytes: route, content_type: url.endsWith(".HTML") ? "text/html" : "application/json" };
  };
}

const SITE = "https://lis.virginia.gov";
const FILES = "https://lis.blob.core.windows.net/files";
const list_url = (bill: string, session: string) =>
  `${SITE}/LegislationText/api/getlegislationtextlistasync/?legislationNumber=${bill}&sessionCode=${session}`;
const detail_url = (id: number) =>
  `${SITE}/LegislationText/api/GetLegislationTextByIDAsync?isPublic=true&legislationTextID=${id}`;
const text_id = (list: string, document_code: string) =>
  JSON.parse(fixture(list).toString("utf8")).LegislationTextList
    .find((row: { DocumentCode: string }) => row.DocumentCode === document_code).LegislationTextID as number;

function site_routes(): Record<string, Buffer | number> {
  return {
    [`${SITE}/`]: fixture("index.html"),
    [`${SITE}${virginia_main_bundle_path(fixture("index.html").toString("utf8"))}`]: BUNDLE,
  };
}

describe("virginia_print_from_source_url", () => {
  it("reads session, bill and document code from stored LIS URLs", () => {
    expect(virginia_print_from_source_url(`${SITE}/bill-details/20261/HB343/text/HB343`)).toMatchObject({
      session_code: "20261", session_year: "2026", bill_number: "HB343", document_code: "HB343",
    });
    expect(virginia_print_from_source_url(`${SITE}/bill-details/20261/HB558/text/CHAP0171`)?.document_code)
      .toBe("CHAP0171");
  });

  it("refuses other hosts and document codes for another bill", () => {
    expect(virginia_print_from_source_url("https://example.org/bill-details/20261/HB343/text/HB343")).toBeNull();
    expect(virginia_print_from_source_url(`${SITE}/bill-details/20261/HB343/text/HB344`)).toBeNull();
  });
});

describe("site key and bundle", () => {
  it("finds the one main bundle in the real site index", () => {
    expect(virginia_main_bundle_path(fixture("index.html").toString("utf8"))).toBe("/static/js/main.5703b961.chunk.js");
  });

  it("requires exactly one client key", () => {
    expect(virginia_client_key_from_bundle(BUNDLE.toString("utf8"))).toBe(PLACEHOLDER_KEY);
    expect(() => virginia_client_key_from_bundle("no key here")).toThrow();
  });
});

describe("virginia_file_identity", () => {
  it("reads the session year from the print's own header", () => {
    expect(virginia_file_identity(fixture("1083780.HTML").toString("utf8")).session_year).toBe("2026");
    expect(virginia_file_identity(fixture("1229381.HTML").toString("utf8")).session_year).toBe("2027");
    expect(virginia_file_identity(fixture("1138997.HTML").toString("utf8")).session_year).toBe("2026");
  });
});

describe("fetch_virginia_official_print", () => {
  it("fetches the official file for a single-session print and sends the key", async () => {
    const id = text_id("HB343-20261-list.json", "HB343");
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetcher = fake_fetcher({
      ...site_routes(),
      [list_url("HB343", "20261")]: fixture("HB343-20261-list.json"),
      [detail_url(id)]: fixture("HB343-20261-detail.json"),
      [`${FILES}/1083923.HTML`]: fixture("1083923.HTML"),
    }, seen);
    const print = virginia_print_from_source_url(`${SITE}/bill-details/20261/HB343/text/HB343`)!;
    const result = await fetch_virginia_official_print(print, fetcher);
    expect(result.source_url).toBe(`${FILES}/1083923.HTML`);
    expect(result.bytes.equals(fixture("1083923.HTML"))).toBe(true);
    expect(result.legislation_text_id).toBe(id);
    expect(seen.filter(call => call.url.includes("/LegislationText/api/")).every(call => call.headers.WebAPIKey === PLACEHOLDER_KEY))
      .toBe(true);
    expect(seen.filter(call => call.url.startsWith(FILES)).every(call => !call.headers.WebAPIKey)).toBe(true);
  });

  it("picks the 2027 copy of a carried-over print for the 2027 session", async () => {
    const id = text_id("HB300-20271-list.json", "HB300");
    const fetcher = fake_fetcher({
      ...site_routes(),
      [list_url("HB300", "20271")]: fixture("HB300-20271-list.json"),
      [detail_url(id)]: fixture("HB300-20271-detail.json"),
      [`${FILES}/1083780.HTML`]: fixture("1083780.HTML"),
      [`${FILES}/1229381.HTML`]: fixture("1229381.HTML"),
    });
    const print = virginia_print_from_source_url(`${SITE}/bill-details/20271/HB300/text/HB300`)!;
    const result = await fetch_virginia_official_print(print, fetcher);
    expect(result.source_url).toBe(`${FILES}/1229381.HTML`);
  });

  it("accepts a carried-over print whose copies are byte-identical", async () => {
    const id = text_id("HB919HC1-20271-list.json", "HB919HC1");
    const fetcher = fake_fetcher({
      ...site_routes(),
      [list_url("HB919", "20271")]: fixture("HB919HC1-20271-list.json"),
      [detail_url(id)]: fixture("HB919HC1-20271-detail.json"),
      [`${FILES}/1138997.HTML`]: fixture("1138997.HTML"),
      [`${FILES}/1231066.HTML`]: fixture("1231066.HTML"),
    });
    const print = virginia_print_from_source_url(`${SITE}/bill-details/20271/HB919/text/HB919HC1`)!;
    const result = await fetch_virginia_official_print(print, fetcher);
    expect(result.source_url).toBe(`${FILES}/1138997.HTML`);
  });

  it("refuses when the copies differ and none names the session", async () => {
    const id = text_id("HB300-20271-list.json", "HB300");
    const fetcher = fake_fetcher({
      ...site_routes(),
      [list_url("HB300", "20271")]: fixture("HB300-20271-list.json"),
      [detail_url(id)]: fixture("HB300-20271-detail.json"),
      [`${FILES}/1083780.HTML`]: fixture("1083780.HTML"),
      // A 2026 header in both places: no copy names 2027 and they differ.
      [`${FILES}/1229381.HTML`]: fixture("1083780.HTML").subarray(0, fixture("1083780.HTML").length - 1),
    });
    const print = virginia_print_from_source_url(`${SITE}/bill-details/20271/HB300/text/HB300`)!;
    await expect(fetch_virginia_official_print(print, fetcher)).rejects.toThrow("virginia_print_session_unmatched");
  });

  it("refuses a print the text list does not hold", async () => {
    const fetcher = fake_fetcher({
      ...site_routes(),
      [list_url("HB343", "20261")]: fixture("HB343-20261-list.json"),
    });
    const print = virginia_print_from_source_url(`${SITE}/bill-details/20261/HB343/text/HB343H1`)!;
    await expect(fetch_virginia_official_print(print, fetcher)).rejects.toThrow("virginia_print_not_listed");
  });

  it("stops when the site index does not load", async () => {
    const fetcher = fake_fetcher({ [`${SITE}/`]: 503 });
    const print = virginia_print_from_source_url(`${SITE}/bill-details/20261/HB343/text/HB343`)!;
    await expect(fetch_virginia_official_print(print, fetcher)).rejects.toThrow("virginia_site_failed:503");
  });
});

describe("virginia key cache", () => {
  const routes = () => {
    const id = text_id("HB343-20261-list.json", "HB343");
    return {
      ...site_routes(),
      [list_url("HB343", "20261")]: fixture("HB343-20261-list.json"),
      [detail_url(id)]: fixture("HB343-20261-detail.json"),
      [`${FILES}/1083923.HTML`]: fixture("1083923.HTML"),
    } as Record<string, Buffer | number>;
  };
  const print = () => virginia_print_from_source_url(`${SITE}/bill-details/20261/HB343/text/HB343`)!;
  const bundle_reads = (seen: { url: string }[]) => seen.filter(call => call.url.includes("/static/js/")).length;

  it("reads the site bundle once for a run of prints", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    let clock = 0;
    const cache = create_virginia_key_cache(60_000, () => clock);
    const fetcher = fake_fetcher(routes(), seen);
    await fetch_virginia_official_print(print(), fetcher, cache);
    clock = 30_000;
    await fetch_virginia_official_print(print(), fetcher, cache);
    expect(bundle_reads(seen)).toBe(1);
    clock = 61_000;
    await fetch_virginia_official_print(print(), fetcher, cache);
    expect(bundle_reads(seen)).toBe(2);
  });

  it("drops a refused key and reads it again", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const cache = create_virginia_key_cache(60_000, () => 0);
    cache.entry = { key: "11111111-1111-1111-1111-111111111111", read_at_ms: 0 };
    const base = fake_fetcher(routes(), seen);
    const fetcher: virginia_fetch = async (url, headers = {}) =>
      headers.WebAPIKey === "11111111-1111-1111-1111-111111111111"
        ? { status: 401, bytes: Buffer.alloc(0), content_type: null }
        : base(url, headers);
    const result = await fetch_virginia_official_print(print(), fetcher, cache);
    expect(result.source_url).toBe(`${FILES}/1083923.HTML`);
    expect(cache.entry?.key).toBe(PLACEHOLDER_KEY);
    expect(bundle_reads(seen)).toBe(1);
  });
});
