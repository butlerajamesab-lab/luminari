/**
 * Native Nations site terms survey. Reads ONLY the pages already stored in
 * public.native_nation_site_capture_v1; it never contacts a nation's site.
 *
 * Why: the capture worker honors robots.txt, but a nation's own written terms
 * can forbid scripted reading or copying without the nation's written
 * permission (found 2026-12-21: cowlitz.org/terms-use, chinookjustice.org/
 * terms-conditions/). robots.txt does not carry those terms. This survey
 * lists, per nation, the terms-type links and permission-type wording visible
 * in the stored pages, so a person can read each nation's terms and decide.
 * It decides nothing itself and changes no stored page.
 *
 * The two patterns are the ones in the tribal cards tool
 * (project files tribal-cards/tools/terms_check.py), kept the same on purpose
 * so both readers apply one rule.
 */
import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { query_with_diagnostics } from "./db";

export const TERMS_SURVEY_VERSION = "native-nation-terms-survey-v1";

const TERMS_LINK_PATTERN =
  /\bterms\b|conditions of use|legal notice|disclaimer|copyright|permissions?\b|use policy/i;
const PERMISSION_WORDING_PATTERN =
  /do not reproduce|may not be (used|reproduced|copied)|without (the |our )?(official |express |prior )*written permission|automated means|web crawlers?|screen scrapers?|data mining|no part of (the|this) site/gi;
const MAX_LINK_TEXT = 60;
const MAX_WORDING_PER_NATION = 5;
const PASSAGE_BEFORE = 120;
const PASSAGE_AFTER = 160;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "\u00a9",
};

export function decode_entities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export type terms_link = { link_text: string; href: string };
export type wording_hit = { capture_id: number; page_url: string | null; passage: string };

/** Links whose text or address names terms, copyright, permissions or a legal notice. */
export function find_terms_links(html: string, page_url: string | null): terms_link[] {
  const found = new Map<string, terms_link>();
  for (const match of html.matchAll(/<a[^>]+href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const link_text = decode_entities(match[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    const raw_href = decode_entities(match[1]).trim();
    if (link_text.length >= MAX_LINK_TEXT) continue;
    if (!TERMS_LINK_PATTERN.test(`${link_text} ${raw_href}`)) continue;
    let href = raw_href;
    try {
      if (page_url) href = new URL(raw_href, page_url).toString();
    } catch {
      href = raw_href;
    }
    found.set(`${link_text}\n${href}`, { link_text, href });
  }
  return [...found.values()];
}

/**
 * Text a visitor sees: scripts, styles and tags removed, and every run of
 * white space made one space, so a phrase split across source lines or
 * wrapped in emphasis tags still reads as the visitor reads it.
 */
export function visible_text(html: string): string {
  return decode_entities(
    html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim();
}

/** Passages of visible text that speak of permission, copying or automated reading. */
export function find_permission_wording(html: string): string[] {
  const text = visible_text(html);
  const passages: string[] = [];
  for (const match of text.matchAll(PERMISSION_WORDING_PATTERN)) {
    const start = Math.max(0, (match.index ?? 0) - PASSAGE_BEFORE);
    const end = (match.index ?? 0) + match[0].length + PASSAGE_AFTER;
    passages.push(text.slice(start, end).replace(/\s+/g, " ").trim());
  }
  return passages;
}

export type stored_page = { capture_id: number; page_role: string; final_url: string | null; html: string };
export type nation_survey = {
  nation_key: string;
  pages_scanned: number;
  home_capture_id: number | null;
  terms_links: terms_link[];
  wording_hits: wording_hit[];
  wording_hit_count: number;
  signal: "none" | "terms_link" | "wording" | "terms_link_and_wording";
};

export function survey_nation(nation_key: string, pages: stored_page[]): nation_survey {
  const links = new Map<string, terms_link>();
  const wording_hits: wording_hit[] = [];
  let wording_hit_count = 0;
  for (const page of pages) {
    for (const link of find_terms_links(page.html, page.final_url)) links.set(`${link.link_text}\n${link.href}`, link);
    for (const passage of find_permission_wording(page.html)) {
      wording_hit_count += 1;
      if (wording_hits.length < MAX_WORDING_PER_NATION) {
        wording_hits.push({ capture_id: page.capture_id, page_url: page.final_url, passage });
      }
    }
  }
  const terms_links = [...links.values()].sort((a, b) => a.href.localeCompare(b.href) || a.link_text.localeCompare(b.link_text));
  const signal = terms_links.length > 0
    ? (wording_hit_count > 0 ? "terms_link_and_wording" : "terms_link")
    : (wording_hit_count > 0 ? "wording" : "none");
  return {
    nation_key,
    pages_scanned: pages.length,
    home_capture_id: pages.find(page => page.page_role === "home")?.capture_id ?? null,
    terms_links,
    wording_hits,
    wording_hit_count,
    signal,
  };
}

export const NATIONS_WITH_STORED_PAGES_SQL = `
  select distinct nation_key
  from public.native_nation_site_capture_v1
  where body_gzip is not null
  order by nation_key
`;

// The newest stored copy of each page a nation has.
export const NATION_STORED_PAGES_SQL = `
  select distinct on (requested_url)
         capture_id, page_role, final_url, content_type, body_gzip
  from public.native_nation_site_capture_v1
  where nation_key = $1 and body_gzip is not null
  order by requested_url, captured_at desc, capture_id desc
`;

export const INSERT_SURVEY_SQL = `
  insert into public.native_nation_site_terms_survey_v1 (
    survey_run_id, survey_version, nation_key, pages_scanned, home_capture_id,
    signal, terms_links, wording_hits, wording_hit_count
  ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)
`;

type stored_row = {
  capture_id: string | number; page_role: string; final_url: string | null;
  content_type: string | null; body_gzip: Buffer;
};

export async function read_nation_pages(nation_key: string): Promise<stored_page[]> {
  const result = await query_with_diagnostics<stored_row>(
    NATION_STORED_PAGES_SQL, [nation_key], { label: "native_nation_terms_survey_pages", query_timeout_ms: 30_000 },
  );
  const pages: stored_page[] = [];
  for (const row of result.rows) {
    if (row.content_type && !/html|text/i.test(row.content_type)) continue;
    pages.push({
      capture_id: Number(row.capture_id),
      page_role: row.page_role,
      final_url: row.final_url,
      html: gunzipSync(row.body_gzip).toString("utf8"),
    });
  }
  return pages;
}

export type survey_summary = {
  survey_run_id: string;
  survey_version: string;
  write: boolean;
  nations: number;
  pages_scanned: number;
  by_signal: Record<string, number>;
};

/** Survey every nation with stored pages. Stores one row per nation only when write is true. */
export async function run_terms_survey(
  options: { write: boolean; on_nation?: (survey: nation_survey) => void },
): Promise<survey_summary> {
  const survey_run_id = randomUUID();
  const nations = await query_with_diagnostics<{ nation_key: string }>(
    NATIONS_WITH_STORED_PAGES_SQL, [], { label: "native_nation_terms_survey_nations", query_timeout_ms: 30_000 },
  );
  const summary: survey_summary = {
    survey_run_id, survey_version: TERMS_SURVEY_VERSION, write: options.write,
    nations: 0, pages_scanned: 0, by_signal: {},
  };
  for (const { nation_key } of nations.rows) {
    const survey = survey_nation(nation_key, await read_nation_pages(nation_key));
    summary.nations += 1;
    summary.pages_scanned += survey.pages_scanned;
    summary.by_signal[survey.signal] = (summary.by_signal[survey.signal] ?? 0) + 1;
    if (options.write) {
      await query_with_diagnostics(INSERT_SURVEY_SQL, [
        survey_run_id, TERMS_SURVEY_VERSION, survey.nation_key, survey.pages_scanned, survey.home_capture_id,
        survey.signal, JSON.stringify(survey.terms_links), JSON.stringify(survey.wording_hits), survey.wording_hit_count,
      ], { label: "native_nation_terms_survey_insert", query_timeout_ms: 10_000 });
    }
    options.on_nation?.(survey);
  }
  return summary;
}
