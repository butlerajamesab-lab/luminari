import { record_official_print_html } from "./official-print-html-observation";
import {
  official_print_pdf_originals_enabled,
  record_official_print_pdf,
} from "./official-print-pdf-observation";
import { create_idle_backoff, type idle_backoff } from "./_core/idle-backoff";
import { randomUUID } from "node:crypto";
import { query_with_diagnostics } from "./db";
import { background_feature_enabled } from "./runtime-role";
import {
  read_live_target,
  type live_generation_target,
} from "./civic-genome-version-admission-driver";
import {
  ensure_rosetta_source_document,
  extract_version_source,
  load_version,
  record_amendment_attachment,
  register_rosetta_amendment_attachment,
  register_rosetta_source_content,
  resolve_current_amendment_attachment,
} from "./civic-genome-legislative-version-pipeline";

/**
 * Engine-neutral Lane 2 restoration: legislative-version source ingestion.
 *
 * The retired automatic conveyor (the legislative-version pipeline's
 * automatic processing entry and the legislative-version queue worker)
 * stays retired. This driver is the separately verified, engine-neutral
 * admission path the retirement requires. It performs Lane 2's canonical work
 * only: take the exact Civic Genome version toward Rosetta, preserve its exact
 * source, register the exact Rosetta source content, and record the version as
 * source_ingested. It never invokes decomposition (Rosetta owns execution and
 * routing), never binds a result, never assembles, and carries no generation
 * name of its own: every cycle reads the PLATFORM's live selected target
 * (Rosetta owns selection; owner directive 2026-12-14: the Genome points at
 * the platform, never at an engine) and requires only that Rosetta attests
 * it as valid (selection, installed engine and read contract), standing down
 * without writing anything when they do not.
 *
 * Claimed work is narrow by construction: queue rows still eligible, due, and
 * unlocked (or holding only a stale lease), whose version is still in the
 * registered state. Ingested versions are never re-claimed here; degraded and
 * held rows are evidence states this driver does not select, replay, or repair.
 *
 * Transient failures are bounded, not endless. A failure that is not
 * deterministic (transport, pool pressure, or an unclassified database
 * error) defers the row for a later retry, and each deferral is counted in
 * the version's own receipt (ingestion_transient_failure_count). The queue
 * row's attempt_count is never touched: result observation claims completed
 * rows by it. At the configured cap the row is parked as degraded evidence
 * with the exact error and an ingestion_retry_cap receipt record — visible,
 * countable, never silently dropped, never deleted. A poison source can
 * therefore never loop unbounded, whatever its cause; new evidence re-enters
 * through the governed registration path, exactly as for deterministic
 * parks. The count is read under the claim lease, so it cannot race; if the
 * count write itself fails after a defer, the cap lands one cycle late,
 * never early and never never.
 */

const DEFAULT_POLL_INTERVAL_MS = 60_000;
const MIN_POLL_INTERVAL_MS = 15_000;
const MAX_POLL_INTERVAL_MS = 300_000;
const DEFAULT_BATCH_SIZE = 5;
const MIN_BATCH_SIZE = 1;
const MAX_BATCH_SIZE = 25;
const LEASE_STALE_AFTER_MINUTES = 60;
const TRANSIENT_RETRY_MINUTES = 5;
const DEFAULT_MAX_TRANSIENT_FAILURES = 5;
const MIN_MAX_TRANSIENT_FAILURES = 1;
const MAX_MAX_TRANSIENT_FAILURES = 25;

const ingestion_worker_id = [
  "genome-rosetta-ingestion",
  process.pid,
  randomUUID(),
].join(":");

let timer: NodeJS.Timeout | null = null;
let backoff: idle_backoff | null = null;
let running = false;
let stopped = false;
// Versions this process has finished (ingested or parked) since it started.
let run_finished_count = 0;

export type run_progress =
  | { action: "continue"; remaining: number | null }
  | { action: "stop"; reason: "run_limit_reached" | "queue_drained" };

/**
 * Run control (owner directive 2026-12-04): a run stops when its number is
 * reached or when there is nothing left to claim; it never polls forever.
 * Progress is the queue itself: a finished version leaves the eligible
 * state, so the next run continues from where this one stopped and never
 * starts over. limit null means no number was set.
 */
export function plan_run_progress(
  finished: number,
  limit: number | null,
  claimed_this_cycle: number | null,
): run_progress {
  if (limit !== null && finished >= limit) return { action: "stop", reason: "run_limit_reached" };
  if (claimed_this_cycle === 0) return { action: "stop", reason: "queue_drained" };
  return { action: "continue", remaining: limit === null ? null : limit - finished };
}

export function parse_run_limit(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error("genome_rosetta_ingestion_run_limit_invalid");
  return n;
}

export type ingestion_cycle_plan =
  | { action: "stand_down"; reason: string }
  | { action: "ingest" };

export function plan_ingestion_cycle(
  live: live_generation_target | null,
): ingestion_cycle_plan {
  if (!live) return { action: "stand_down", reason: "live_target_unreadable" };
  if (live.identity_valid !== true) return { action: "stand_down", reason: "live_identity_invalid" };
  if (live.engine_identity_valid !== true) return { action: "stand_down", reason: "live_engine_identity_invalid" };
  if (live.read_identity_valid !== true) return { action: "stand_down", reason: "live_read_identity_invalid" };
  if (typeof live.ruleset_version !== "string" || !live.ruleset_version.trim()) {
    return { action: "stand_down", reason: "live_ruleset_version_missing" };
  }
  return { action: "ingest" };
}

export type transient_failure_plan =
  | { action: "defer"; failure_count: number }
  | { action: "park"; failure_count: number };

/**
 * The retry cap, as a pure decision: given the transient failure count the
 * version's receipt already records and the configured cap, the next
 * transient failure either defers once more (count incremented) or parks
 * the row for good (count at the cap). Pure and total so the regression
 * tests can drive a job through repeated failures without a database.
 */
export function plan_transient_failure(
  recorded_failure_count: number,
  max_failures: number,
): transient_failure_plan {
  const safe_recorded = Number.isFinite(recorded_failure_count)
    ? Math.max(0, Math.trunc(recorded_failure_count))
    : 0;
  const safe_cap = Number.isFinite(max_failures)
    ? Math.min(
        MAX_MAX_TRANSIENT_FAILURES,
        Math.max(MIN_MAX_TRANSIENT_FAILURES, Math.trunc(max_failures)),
      )
    : DEFAULT_MAX_TRANSIENT_FAILURES;
  const failure_count = safe_recorded + 1;
  return failure_count >= safe_cap
    ? { action: "park", failure_count }
    : { action: "defer", failure_count };
}

export const CLAIM_INGESTION_JOBS_SQL = `
  with candidate as (
    select queue.queue_id, queue.created_at
      from public.civic_genome_legislative_version_queue queue
      join public.civic_genome_bill_version version
        on version.bill_version_id = queue.bill_version_id
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => ${LEASE_STALE_AFTER_MINUTES})
       )
       and version.processing_state = 'registered'
       -- Continue after the last row this run claimed; never re-walk the list.
       and ($3::timestamptz is null or (queue.created_at, queue.queue_id) > ($3::timestamptz, $4::uuid))
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit $1::int
  ), claimed as (
    update public.civic_genome_legislative_version_queue queue
       set locked_at = now(),
           locked_by = $2::text,
           updated_at = now()
      from candidate
     where queue.queue_id = candidate.queue_id
    returning queue.queue_id::text as queue_id,
              queue.bill_version_id::text as bill_version_id,
              queue.created_at
  )
  select claimed.queue_id,
         claimed.created_at,
         claimed.bill_version_id,
         coalesce(
           (version.receipt_json->>'ingestion_transient_failure_count')::int,
           0
         ) as transient_failure_count
    from claimed
    join public.civic_genome_bill_version version
      on version.bill_version_id = claimed.bill_version_id::uuid
   order by claimed.created_at, claimed.queue_id`;

/**
 * Crash-window recovery: if the worker exits after a version's
 * source-ingested transition commits but before its queue lease is released,
 * the row can never be claimed again here (its version is no longer
 * registered) and downstream lanes require a null lock. Release stale leases
 * on rows whose version already left the registered state. The version's
 * source is never re-fetched or re-registered by this sweep.
 */
export const RECOVER_STRANDED_INGESTED_SQL = `
  update public.civic_genome_legislative_version_queue queue
     set locked_at = null,
         locked_by = null,
         updated_at = now()
    from public.civic_genome_bill_version version
   where version.bill_version_id = queue.bill_version_id
     and queue.queue_state = 'eligible'
     and queue.locked_at is not null
     and queue.locked_at < now() - make_interval(mins => ${LEASE_STALE_AFTER_MINUTES})
     and version.processing_state <> 'registered'
  returning queue.queue_id`;

export const COMPLETE_INGESTION_JOB_SQL = `
  update public.civic_genome_legislative_version_queue
     set locked_at = null,
         locked_by = null,
         last_failure_class = null,
         last_error_code = null,
         updated_at = now()
   where queue_id = $1::uuid
     and locked_by = $2::text`;

export const PARK_INGESTION_JOB_SQL = `
  update public.civic_genome_legislative_version_queue
     set queue_state = 'degraded',
         next_attempt_at = 'infinity'::timestamptz,
         locked_at = null,
         locked_by = null,
         last_failure_class = 'ingestion_parked',
         last_error_code = $3::text,
         updated_at = now()
   where queue_id = $1::uuid
     and locked_by = $2::text`;

export const DEFER_INGESTION_JOB_SQL = `
  update public.civic_genome_legislative_version_queue
     set locked_at = null,
         locked_by = null,
         last_failure_class = 'ingestion_transient',
         last_error_code = $3::text,
         next_attempt_at = now() + make_interval(mins => ${TRANSIENT_RETRY_MINUTES}),
         updated_at = now()
   where queue_id = $1::uuid
     and locked_by = $2::text`;

/**
 * The transient failure count lives in the version's receipt, alongside the
 * ingestion record itself: raw evidence about this version's own ingestion
 * history, under this lane's own key namespace, never a derivative receipt.
 * The queue row's attempt_count is deliberately not used — result
 * observation claims completed rows by it.
 */
export const RECORD_TRANSIENT_FAILURE_SQL = `
  update public.civic_genome_bill_version
     set receipt_json = receipt_json || jsonb_build_object(
           'ingestion_transient_failure_count', $2::int,
           'ingestion_last_transient_error_code', $3::text,
           'ingestion_last_transient_failure_at', now()
         ),
         updated_at = now()
   where bill_version_id = $1::uuid`;

export const RECORD_RETRY_CAP_SQL = `
  update public.civic_genome_bill_version
     set receipt_json = receipt_json || jsonb_build_object(
           'ingestion_transient_failure_count', $2::int,
           'ingestion_last_transient_error_code', $3::text,
           'ingestion_last_transient_failure_at', now(),
           'ingestion_retry_cap', jsonb_build_object(
             'contract', 'lighthouse-ingestion-retry-cap-v1',
             'max_transient_failures', $4::int,
             'failure_count', $2::int,
             'last_error_code', $3::text,
             'reached_at', now()
           )
         ),
         updated_at = now()
   where bill_version_id = $1::uuid`;

/**
 * The Genome-side ingestion record. The bill-version receipt quarantine
 * (zz_civic_genome_block_bill_version_rosetta_receipt_v1) deliberately
 * rejects newly introduced receipt keys in the rosetta_/assembly_/prism_
 * namespaces: those are derivative receipts, and this lane records raw
 * evidence only. The record therefore carries the source document id, the
 * exact source hashes, and the durable-content registration facts — the
 * fields the quarantine's own text says to preserve — and no derivative
 * receipt keys. The Rosetta content row itself remains reachable through
 * the recorded source document id and source content hash.
 */
export const RECORD_INGESTION_SQL = `
  update public.civic_genome_bill_version
     set rosetta_source_document_id = $2::bigint,
         processing_state = 'source_ingested',
         failure_code = null,
         receipt_json = receipt_json || jsonb_build_object(
           'source_document_id', $2::bigint,
           'source_version', $3::text,
           'source_url', $4::text,
           'source_content_hash', $5::text,
           'source_byte_hash', $6::text,
           'text_extractor_version', $7::text,
           'durable_source_content_contract', $8::text,
           'durable_source_content_replayed', $9::boolean,
           'durable_source_content_registered_at', $10::timestamptz
         ),
         updated_at = now()
   where bill_version_id = $1::uuid`;

type extracted_source = Awaited<ReturnType<typeof extract_version_source>>;
type registered_content = Awaited<
  ReturnType<typeof register_rosetta_source_content>
>;

async function record_ingestion(
  job: ingestion_job,
  source_document_id: number,
  source: extracted_source,
  content: registered_content,
): Promise<void> {
  await query_with_diagnostics(RECORD_INGESTION_SQL, [
    job.bill_version_id,
    source_document_id,
    source.source_version,
    source.source_url,
    source.source_content_hash,
    source.source_byte_hash,
    source.extractor_version,
    content.contract,
    content.replayed,
    content.registered_at,
  ], {
    label: "genome_rosetta_ingestion_record",
    pool_acquire_timeout_ms: 1_000,
    query_timeout_ms: 10_000,
  });
}

function enabled(): boolean {
  return background_feature_enabled("GENOME_ROSETTA_INGESTION_ENABLED");
}

function bounded_batch_size(): number {
  const raw = Number(process.env.GENOME_ROSETTA_INGESTION_BATCH_SIZE);
  if (!Number.isFinite(raw)) return DEFAULT_BATCH_SIZE;
  return Math.min(MAX_BATCH_SIZE, Math.max(MIN_BATCH_SIZE, Math.trunc(raw)));
}

function bounded_poll_interval_ms(): number {
  const raw = Number(process.env.GENOME_ROSETTA_INGESTION_POLL_MS);
  if (!Number.isFinite(raw)) return DEFAULT_POLL_INTERVAL_MS;
  return Math.min(
    MAX_POLL_INTERVAL_MS,
    Math.max(MIN_POLL_INTERVAL_MS, Math.trunc(raw)),
  );
}

function bounded_max_transient_failures(): number {
  const raw = Number(process.env.GENOME_ROSETTA_INGESTION_MAX_TRANSIENT_FAILURES);
  if (!Number.isFinite(raw)) return DEFAULT_MAX_TRANSIENT_FAILURES;
  return Math.min(
    MAX_MAX_TRANSIENT_FAILURES,
    Math.max(MIN_MAX_TRANSIENT_FAILURES, Math.trunc(raw)),
  );
}

function error_code(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    const prefix = typeof code === "string" ? `${code}:` : "";
    return `${prefix}${error.message}`.slice(0, 200);
  }
  return "unknown";
}

/**
 * Failures that describe the source itself, not the moment: the document is
 * not legislative law, its URL or reference date cannot support exact-source
 * registration, or an amendment's attachment against its exact base cannot be
 * resolved. These park the queue row as a degraded evidence state with the
 * exact reason; they are never retried blindly and never reclassified here.
 */
export function is_deterministic_ingestion_failure(error: unknown): boolean {
  const code = error_code(error);
  return (
    code.includes("legislative_version_non_legislative_document")
    || code.includes("legislative_version_source_url_invalid")
    // These failures are determined by the extracted bytes and source shape.
    // The retired queue already classifies these as deterministic. Repeating
    // an identical source fetch cannot produce a certified complete law.
    // Park with the exact error; new official source evidence must re-enter
    // through its governed version/source registration path.
    || code.includes("docket_html_text_incomplete")
    || code.includes("legislative_version_pdf_text_incomplete")
    || code.includes("legislative_version_html_text_incomplete")
    || code.includes("legislative_version_reference_date_unavailable")
    || code.includes("legislative_amendment_attachment_unresolved")
    || code.includes("legislative_amendment_base_content_unavailable")
    || code.includes("legislative_amendment_attachment_state_unresolved")
    || code.includes("legislative_amendment_attachment_not_resolved")
    // Official fetch failed and the paid LegiScan copy was refused by the
    // paid-fallback gate (bill not current, or monthly reserve reached).
    // Park with the reason; never retry blindly. Release SQL is in the gate
    // package; rows parked for the reserve are released after the month rolls.
    || code.includes("legislative_version_provider_fallback_not_eligible")
    || code.includes("legislative_version_provider_fallback_budget_reserve")
  );
}

type ingestion_job = {
  queue_id: string;
  created_at: Date | string;
  bill_version_id: string;
  transient_failure_count: number;
};

// The last row this run claimed. The next claim starts right after it.
let run_cursor: { created_at: Date | string; queue_id: string } | null = null;

async function claim_ingestion_jobs(
  batch_size: number,
): Promise<ingestion_job[]> {
  const { rows } = await query_with_diagnostics<ingestion_job>(
    CLAIM_INGESTION_JOBS_SQL,
    [batch_size, ingestion_worker_id, run_cursor?.created_at ?? null, run_cursor?.queue_id ?? null],
    {
      label: "genome_rosetta_ingestion_claim",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 10_000,
    },
  );
  const last = rows[rows.length - 1];
  if (last) run_cursor = { created_at: last.created_at, queue_id: last.queue_id };
  return rows;
}

async function complete_ingestion_job(job: ingestion_job): Promise<void> {
  await query_with_diagnostics(
    COMPLETE_INGESTION_JOB_SQL,
    [job.queue_id, ingestion_worker_id],
    {
      label: "genome_rosetta_ingestion_complete",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 5_000,
    },
  );
}

async function park_ingestion_job(
  job: ingestion_job,
  reason: string,
): Promise<void> {
  await query_with_diagnostics(
    PARK_INGESTION_JOB_SQL,
    [job.queue_id, ingestion_worker_id, reason.slice(0, 200)],
    {
      label: "genome_rosetta_ingestion_park",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 5_000,
    },
  );
}

async function defer_ingestion_job(
  job: ingestion_job,
  reason: string,
): Promise<void> {
  await query_with_diagnostics(
    DEFER_INGESTION_JOB_SQL,
    [job.queue_id, ingestion_worker_id, reason.slice(0, 200)],
    {
      label: "genome_rosetta_ingestion_defer",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 5_000,
    },
  );
}

async function record_transient_failure(
  job: ingestion_job,
  failure_count: number,
  reason: string,
): Promise<void> {
  await query_with_diagnostics(
    RECORD_TRANSIENT_FAILURE_SQL,
    [job.bill_version_id, failure_count, reason.slice(0, 200)],
    {
      label: "genome_rosetta_ingestion_record_transient_failure",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 5_000,
    },
  );
}

async function record_retry_cap(
  job: ingestion_job,
  failure_count: number,
  reason: string,
  max_failures: number,
): Promise<void> {
  await query_with_diagnostics(
    RECORD_RETRY_CAP_SQL,
    [job.bill_version_id, failure_count, reason.slice(0, 200), max_failures],
    {
      label: "genome_rosetta_ingestion_record_retry_cap",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 5_000,
    },
  );
}

/**
 * Ingest one version's exact source into Rosetta. Returns "ingested" when the
 * source is registered and the version recorded as source_ingested (for an
 * amendment, its attachment against the exact base is registered too), or
 * "parked" when the source is ingested but the amendment attachment is an
 * evidence state that must wait (unresolved or awaiting its base content).
 * Throws only for failures before or during source registration itself.
 */
async function ingest_version_source(
  job: ingestion_job,
): Promise<"ingested" | "parked"> {
  const version = await load_version(job.bill_version_id);
  const source_document_id = await ensure_rosetta_source_document(version);
  const source = await extract_version_source(version, null);
  const content = await register_rosetta_source_content(
    source_document_id,
    source,
  );
  // Same rule as the fetch-only version lane: an official web print keeps
  // its original HTML (its marks) beside the flattened text. Recorded before
  // record_ingestion so a failure leaves the version claimable for retry; the
  // content registration replays.
  if (source.official_html) {
    await record_official_print_html({
      source_content_id: content.source_content_id,
      source_url: source.source_url,
      byte_sha256: source.source_byte_hash,
      html: source.official_html,
      fetched_at: source.official_html_fetched_at ?? new Date().toISOString(),
    });
  }
  // The same for a PDF print: its original bytes keep the marks.
  if (source.official_pdf && official_print_pdf_originals_enabled()) {
    await record_official_print_pdf({
      source_content_id: content.source_content_id,
      source_url: source.source_url,
      byte_sha256: source.source_byte_hash,
      pdf: source.official_pdf,
      fetched_at: source.official_pdf_fetched_at ?? new Date().toISOString(),
    });
  }
  await record_ingestion(job, source_document_id, source, content);

  if (version.document_family !== "amendment") return "ingested";

  const attachment = await resolve_current_amendment_attachment(
    version,
    source,
  );
  if (!attachment) return "ingested";
  if (attachment.resolution.status === "resolved") {
    const receipt = await register_rosetta_amendment_attachment(
      content.source_content_id,
      source.source_content_hash,
      attachment,
    );
    await record_amendment_attachment(job.bill_version_id, attachment, receipt);
    return "ingested";
  }
  if (attachment.resolution.status === "awaiting_base_content") {
    await park_ingestion_job(job, "legislative_amendment_base_content_unavailable");
    return "parked";
  }
  await park_ingestion_job(
    job,
    `legislative_amendment_attachment_unresolved:${attachment.resolution.reason}`,
  );
  return "parked";
}

async function recover_stranded_ingested_jobs(): Promise<number> {
  const { rows } = await query_with_diagnostics<{ released: number }>(
    `with stranded as (${RECOVER_STRANDED_INGESTED_SQL}) select count(*)::int as released from stranded`,
    [],
    {
      label: "genome_rosetta_ingestion_recover_stranded",
      pool_acquire_timeout_ms: 1_000,
      query_timeout_ms: 10_000,
    },
  );
  return rows[0]?.released ?? 0;
}

async function run_ingestion_cycle(): Promise<void> {
  if (running || stopped) return;
  running = true;
  let did_work = false;
  try {
    let live: live_generation_target | null = null;
    try {
      live = await read_live_target();
    } catch {
      live = null;
    }
    const plan = plan_ingestion_cycle(live);
    if (plan.action === "stand_down") {
      console.log("[GenomeRosettaIngestion] stood_down", {
        reason: plan.reason,
      });
      return;
    }

    const recovered = await recover_stranded_ingested_jobs();
    if (recovered > 0) {
      console.log("[GenomeRosettaIngestion] recovered_stranded", {
        released: recovered,
      });
    }

    const run_limit = parse_run_limit(process.env.GENOME_ROSETTA_INGESTION_RUN_LIMIT);
    const before = plan_run_progress(run_finished_count, run_limit, null);
    if (before.action === "stop") {
      console.log("[GenomeRosettaIngestion] run_stopped", { reason: before.reason, finished: run_finished_count, run_limit });
      stop_genome_rosetta_ingestion_driver();
      return;
    }
    const claim_size = before.remaining === null
      ? bounded_batch_size()
      : Math.min(bounded_batch_size(), before.remaining);
    const jobs = await claim_ingestion_jobs(claim_size);
    did_work = jobs.length > 0 || recovered > 0;
    let ingested = 0;
    let parked = 0;
    let deferred = 0;
    let capped = 0;
    for (const job of jobs) {
      try {
        const outcome = await ingest_version_source(job);
        if (outcome === "ingested") {
          await complete_ingestion_job(job);
          ingested += 1;
        } else {
          parked += 1;
        }
      } catch (error) {
        const code = error_code(error);
        if (is_deterministic_ingestion_failure(error)) {
          await park_ingestion_job(job, code);
          parked += 1;
        } else {
          const max_failures = bounded_max_transient_failures();
          const plan = plan_transient_failure(
            job.transient_failure_count,
            max_failures,
          );
          if (plan.action === "park") {
            // Record the cap before parking: if the park write itself
            // fails, the row stays eligible with the cap receipt in place
            // and the next cycle parks it again — the terminal record is
            // never the part that goes missing.
            await record_retry_cap(job, plan.failure_count, code, max_failures);
            await park_ingestion_job(job, code);
            parked += 1;
            capped += 1;
          } else {
            await defer_ingestion_job(job, code);
            await record_transient_failure(job, plan.failure_count, code);
            deferred += 1;
          }
        }
      }
    }
    run_finished_count += ingested + parked;
    const after = plan_run_progress(run_finished_count, run_limit, jobs.length + recovered);
    if (after.action === "stop") {
      console.log("[GenomeRosettaIngestion] run_stopped", { reason: after.reason, finished: run_finished_count, run_limit });
      stop_genome_rosetta_ingestion_driver();
    }
    if (jobs.length > 0) {
      console.log("[GenomeRosettaIngestion] cycle", {
        claimed: jobs.length,
        ingested,
        parked,
        deferred,
        capped,
        rule_set_version: live?.ruleset_version,
      });
    }
  } catch (error) {
    console.error("[GenomeRosettaIngestion] cycle_failed", {
      error_code: error_code(error),
    });
  } finally {
    backoff?.record(did_work);
    running = false;
  }
}

export function start_genome_rosetta_ingestion_driver(): void {
  if (timer || !enabled()) return;
  stopped = false;
  run_finished_count = 0;
  run_cursor = null;
  // Refuse to start on a malformed number rather than run without a stop.
  parse_run_limit(process.env.GENOME_ROSETTA_INGESTION_RUN_LIMIT);
  const delay = bounded_poll_interval_ms();
  console.log("[GenomeRosettaIngestion] started", {
    interval_ms: delay,
    batch_size: bounded_batch_size(),
    run_limit: parse_run_limit(process.env.GENOME_ROSETTA_INGESTION_RUN_LIMIT),
  });
  backoff = create_idle_backoff("genome_rosetta_ingestion", delay, {
    watch_tables: ["public.civic_genome_legislative_version_queue", "public.civic_genome_bill_version", "public.civic_genome_rosetta_generation_target"],
  });
  void run_ingestion_cycle();
  timer = setInterval(() => {
    if (backoff?.should_run() === false) return;
    void run_ingestion_cycle();
  }, delay);
  timer.unref?.();
}

export function stop_genome_rosetta_ingestion_driver(): void {
  stopped = true;
  if (timer) clearInterval(timer);
  timer = null;
}
