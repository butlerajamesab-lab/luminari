/**
 * Operator command for official-print-html-backfill.ts. Dry run unless --write.
 *
 *   node dist/official-print-html-backfill.js --limit 50              (fetch + hash check only)
 *   node dist/official-print-html-backfill.js --host pub.njleg.gov --limit 200 --write
 *   node dist/official-print-html-backfill.js --after <source_content_id> --write
 *   node dist/official-print-html-backfill.js --since 2026-12-19T09:53:00Z --limit 100 --write
 *
 * Reads the stored HTML prints from Rosetta in source_content_id order, one
 * at a time with a pause between fetches. One JSON line per print, then one
 * summary line with counts by outcome and host, and the last id seen (pass it
 * to --after to continue). Rerunning is safe: Rosetta returns the stored row
 * for the same bytes ("replayed").
 */
import "dotenv/config";

import { fetch_bytes } from "./civic-genome-legislative-version-pipeline";
import {
  backfill_official_print_html,
  type backfill_outcome,
  type stored_html_print,
} from "./official-print-html-backfill";
import { record_official_print_html } from "./official-print-html-observation";
import { create_rosetta_supabase_headers } from "./rosetta-supabase-auth";

function option(argv: string[], name: string): string | null {
  const index = argv.indexOf(name);
  return index < 0 ? null : argv[index + 1] ?? null;
}

function required_environment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing_environment:${name}`);
  return value;
}

async function read_page(
  after: string | null,
  host: string | null,
  size: number,
  since: string | null = null,
): Promise<stored_html_print[]> {
  const base_url = required_environment("ROSETTA_SUPABASE_URL");
  const headers = create_rosetta_supabase_headers(
    required_environment("ROSETTA_SUPABASE_SERVICE_ROLE_KEY"),
    { accept: "application/json" },
  );
  const query = new URLSearchParams({
    select: "source_content_id,source_url,source_byte_hash",
    media_type: "eq.text/html",
    order: "source_content_id.asc",
    limit: String(size),
  });
  if (after) query.append("source_content_id", `gt.${after}`);
  if (host) query.append("source_url", `like.https://${host}/*`);
  if (since) query.append("created_at", `gte.${since}`);
  const response = await fetch(`${base_url}/rest/v1/source_document_content?${query}`, {
    headers,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`rosetta_html_prints_read_failed:${response.status}`);
  return await response.json() as stored_html_print[];
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const write = argv.includes("--write");
  const limit = Number(option(argv, "--limit") ?? "50");
  const host = option(argv, "--host");
  const pause_ms = Number(option(argv, "--pause-ms") ?? "500");
  let after = option(argv, "--after");
  // Only prints registered at or after this time (ISO 8601), e.g. ones that
  // arrived before the live worker kept originals on every path.
  const since = option(argv, "--since");
  if (since !== null && Number.isNaN(Date.parse(since))) {
    throw new Error("--since must be an ISO 8601 time");
  }
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a positive whole number");

  const counts: Partial<Record<backfill_outcome, number>> = {};
  const by_host: Record<string, Partial<Record<backfill_outcome, number>>> = {};
  let seen = 0;
  while (seen < limit) {
    const page = await read_page(after, host, Math.min(200, limit - seen), since);
    if (page.length === 0) break;
    for (const print of page) {
      const result = await backfill_official_print_html(print, { write }, {
        fetch_bytes: url => fetch_bytes(url, true),
        record: record_official_print_html,
        now: () => new Date(),
      });
      counts[result.outcome] = (counts[result.outcome] ?? 0) + 1;
      const tally = (by_host[result.host] ??= {});
      tally[result.outcome] = (tally[result.outcome] ?? 0) + 1;
      console.log(JSON.stringify({ kind: "print", ...result }));
      after = print.source_content_id;
      seen += 1;
      if (result.outcome !== "skipped_not_official_page") {
        await new Promise(resolve => setTimeout(resolve, pause_ms));
      }
    }
  }
  console.log(JSON.stringify({ kind: "summary", write, seen, last_id: after, counts, by_host }));
  if ((counts.failed ?? 0) > 0) process.exitCode = 1;
}

if (/official-print-html-backfill(-cli)?\.(js|ts)$/.test(process.argv[1] ?? "")) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
