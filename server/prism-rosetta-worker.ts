import "dotenv/config";
import "./services/fresh-corpus-atomic-startup";
import "./workers/corpus-import-queue-worker";
import { legislative_current_source_scope } from "./legislative-current-source-scope";
import express from "express";
import { start_wake_pulse, stop_wake_pulse } from "./_core/idle-wake-pulse";
import { createServer, type Server } from "node:http";
import { getPool } from "./db";
import {
  prism_rosetta_queue_batch_ids,
  prism_rosetta_queue_canary_id,
} from "./services/prism-rosetta-queue-selection";
import {
  start_prism_rosetta_queue_worker,
  stop_prism_rosetta_queue_worker,
} from "./services/prism-rosetta-queue-worker";
import {
  legislative_version_queue_recovery_contract_scope,
  start_current_result_observation_worker,
  start_legislative_version_queue_worker,
  stop_current_result_observation_worker,
  stop_legislative_version_queue_worker,
} from "./civic-genome-legislative-version-queue-worker";
import {
  background_feature_enabled,
  resolve_lighthouse_runtime_role,
} from "./runtime-role";
import { get_bill_text } from "./services/legiscan";
import {
  is_legacy_genome_decomposition_conveyor_retired,
  is_version_fetch_only_lane_open,
} from "./civic-genome-legacy-decomposition-retirement";
import { docket_router, wait_for_docket_state_refreshes } from "./routes/docket";
import {
  start_docket_state_cache_warmer,
  stop_docket_state_cache_warmer,
} from "./docket-state-cache-warmer";
import {
  start_docket_bill_activation_queue_worker,
  stop_docket_bill_activation_queue_worker,
} from "./docket-jurisdiction-activation-queue-worker";
import {
  start_docket_bill_detail_derived_work_worker,
  stop_docket_bill_detail_derived_work_worker,
} from "./docket-bill-detail-derived-work-worker";
import {
  start_tribal_leadership_refresh,
  stop_tribal_leadership_refresh,
} from "./tribal-leadership-refresh";
import {
  start_native_nation_site_capture,
  stop_native_nation_site_capture,
} from "./native-nation-site-capture";
import {
  start_rosetta_generation_activation_queue_worker,
  stop_rosetta_generation_activation_queue_worker,
} from "./civic-genome-rosetta-generation-queue-worker";
import {
  start_rosetta_generation_target_sync,
  stop_rosetta_generation_target_sync,
} from "./civic-genome-rosetta-generation-target-sync";
import {
  start_genome_version_admission_driver,
  stop_genome_version_admission_driver,
} from "./civic-genome-version-admission-driver";
import {
  start_genome_rosetta_ingestion_driver,
  stop_genome_rosetta_ingestion_driver,
} from "./civic-genome-rosetta-ingestion-driver";
import {
  start_genome_amendment_attachment_driver,
  stop_genome_amendment_attachment_driver,
} from "./civic-genome-amendment-attachment-driver";
import {
  start_rosetta_generation_upgrade_worker,
  stop_rosetta_generation_upgrade_worker,
} from "./civic-genome-rosetta-generation-upgrade-worker";
import {
  start_civic_genome_final_source_reconciliation_worker,
  stop_civic_genome_final_source_reconciliation_worker,
} from "./civic-genome-final-source-reconciliation-worker";

const runtime_role = resolve_lighthouse_runtime_role();
if (runtime_role.role !== "worker" || !runtime_role.valid) {
  throw new Error("prism_worker_runtime_role_required");
}
if (!background_feature_enabled("PRISM_ROSETTA_QUEUE_ENABLED")) {
  throw new Error("prism_worker_feature_grant_required");
}
const canary_queue_id = prism_rosetta_queue_canary_id();
const batch_queue_ids = prism_rosetta_queue_batch_ids();
if (!canary_queue_id && !batch_queue_ids) {
  throw new Error("prism_worker_queue_scope_required");
}
const legislative_version_queue_requested = background_feature_enabled(
  "LEGISLATIVE_VERSION_QUEUE_ENABLED",
);
const legislative_current_sources = legislative_version_queue_requested
  && legislative_current_source_scope();
const legislative_version_queue_recovery_scope =
  legislative_version_queue_requested
    ? legislative_version_queue_recovery_contract_scope()
    : null;
if (
  legislative_version_queue_requested &&
  !legislative_version_queue_recovery_scope && !legislative_current_sources
) {
  throw new Error("prism_worker_legislative_recovery_scope_required");
}
const legiscan_api_key_configured = Boolean(
  process.env.LEGISCAN_API_KEY?.trim(),
);
const legiscan_bill_text_probe_document_id = Number(
  process.env.LEGISCAN_BILL_TEXT_PROBE_DOCUMENT_ID?.trim(),
);
const legiscan_bill_text_probe_configured =
  Number.isSafeInteger(legiscan_bill_text_probe_document_id)
  && legiscan_bill_text_probe_document_id > 0;

const LEGISLATIVE_PROVIDER_PROBE_RETRY_MS = 60 * 60 * 1000;

let legislative_version_queue_enabled = false;
let legislative_probe_retry_timer: NodeJS.Timeout | null = null;
let current_result_observation_enabled = false;
let docket_loopback_server: Server | null = null;
let shutting_down = false;

function resolve_docket_live_detail_refresh_bill_ids(): number[] {
  const raw = process.env.DOCKET_LIVE_DETAIL_REFRESH_BILL_IDS?.trim();
  if (!raw) return [];
  const parts = raw.split(",").map(value => value.trim());
  const ids = parts.map(value => Number(value));
  if (
    ids.length === 0
    || ids.length > 5
    || ids.some(value => !Number.isSafeInteger(value) || value <= 0)
    || new Set(ids).size !== ids.length
  ) {
    throw new Error("docket_live_detail_refresh_batch_invalid_bill_ids");
  }
  return ids;
}

async function run_docket_live_detail_refresh_batch(
  port: number,
  bill_ids: number[],
): Promise<void> {
  const results = await Promise.all(bill_ids.map(async bill_id => {
    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/docket/bill/${bill_id}`,
        { method: "GET", signal: AbortSignal.timeout(120_000) },
      );
      const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
      const source = typeof payload?.source === "string" ? payload.source : null;
      const refresh_state = typeof payload?.refresh_state === "string" ? payload.refresh_state : null;
      const result = response.ok && payload?.ok === true
        && (source === "legiscan_refresh_stale_cache" || source === "legiscan_refresh_empty_cache")
        ? "refreshed"
        : response.ok && payload?.ok === true ? "held_or_cached" : "failed";
      console.log("[DocketWorker] live_detail_refresh_result", {
        bill_id,
        result,
        http_status: response.status,
        source,
        refresh_state,
        error: typeof payload?.error === "string" ? payload.error : null,
        reason: typeof payload?.reason === "string" ? payload.reason : null,
      });
      return result;
    } catch (error) {
      console.error("[DocketWorker] live_detail_refresh_result", {
        bill_id,
        result: "failed",
        error_code: stable_legiscan_failure_code(error),
      });
      return "failed";
    }
  }));
  console.log("[DocketWorker] live_detail_refresh_batch_complete", {
    requested: bill_ids.length,
    refreshed: results.filter(result => result === "refreshed").length,
    held_or_cached: results.filter(result => result === "held_or_cached").length,
    failed: results.filter(result => result === "failed").length,
  });
}

async function start_docket_workers(): Promise<void> {
  const cache_warmer_requested = background_feature_enabled(
    "DOCKET_STATE_CACHE_WARMER_ENABLED",
  );
  const activation_queue_requested = background_feature_enabled(
    "DOCKET_BILL_ACTIVATION_QUEUE_ENABLED",
  );
  const live_detail_refresh_requested = background_feature_enabled(
    "DOCKET_LIVE_DETAIL_REFRESH_BATCH_ENABLED",
  );
  const live_detail_refresh_bill_ids = live_detail_refresh_requested
    ? resolve_docket_live_detail_refresh_bill_ids()
    : [];
  if (live_detail_refresh_requested && live_detail_refresh_bill_ids.length === 0) {
    throw new Error("docket_live_detail_refresh_batch_ids_required");
  }
  if (!cache_warmer_requested && !activation_queue_requested && !live_detail_refresh_requested) return;

  if (activation_queue_requested) {
    start_docket_bill_activation_queue_worker();
  }
  if (!cache_warmer_requested && !live_detail_refresh_requested) return;

  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/docket", docket_router);
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  docket_loopback_server = server;
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("docket_worker_loopback_address_unavailable");
  }
  if (cache_warmer_requested) start_docket_state_cache_warmer(address.port);
  if (live_detail_refresh_requested) {
    console.log("[DocketWorker] live_detail_refresh_batch_started", {
      requested: live_detail_refresh_bill_ids.length,
    });
    await run_docket_live_detail_refresh_batch(address.port, live_detail_refresh_bill_ids);
    if (!cache_warmer_requested) {
      await new Promise<void>(resolve => server.close(() => resolve()));
      docket_loopback_server = null;
    }
  }
  console.log("[DocketWorker] started", {
    cache_warmer_requested,
    activation_queue_requested,
    live_detail_refresh_requested,
    loopback_port: address.port,
  });
}

function stable_legiscan_failure_code(error: unknown): string {
  const message = error instanceof Error ? error.message : "unknown";
  const [candidate] = message.split(":", 1);
  return candidate && /^[a-z0-9_]+$/.test(candidate)
    ? candidate
    : "unknown_legiscan_probe_failure";
}

function schedule_legislative_provider_probe_retry(error_code: string): void {
  // The old conveyor is permanently retired. Never schedule a probe, even
  // after a future certified Rosetta engine is selected or quota recovers.
  if (is_legacy_genome_decomposition_conveyor_retired()) return;
  if (
    legislative_probe_retry_timer
    || shutting_down
    || legislative_version_queue_enabled
    || !legislative_version_queue_requested
    || !error_code.startsWith("legiscan_")
  ) {
    return;
  }

  legislative_probe_retry_timer = setTimeout(() => {
    legislative_probe_retry_timer = null;
    void start_authorized_legislative_queue();
  }, LEGISLATIVE_PROVIDER_PROBE_RETRY_MS);
  legislative_probe_retry_timer.unref?.();

  console.log("[PrismRosettaWorker] legislative_queue_probe_retry_scheduled", {
    error_code,
    retry_ms: LEGISLATIVE_PROVIDER_PROBE_RETRY_MS,
  });
}

async function start_authorized_legislative_queue(): Promise<void> {
  // Guard BEFORE get_bill_text, configuration probing or retry scheduling.
  // A current-result reader is independent; this obsolete auto-execution
  // startup is not an API-health probe or a future-engine admission gate.
  // The opt-in fetch-only lane reads official prints only, so it starts the
  // version worker WITHOUT any LegiScan probe or retry.
  if (is_version_fetch_only_lane_open()) {
    if (!legislative_version_queue_requested || legislative_version_queue_enabled) return;
    if (shutting_down) return;
    try {
      start_legislative_version_queue_worker();
      legislative_version_queue_enabled = true;
      console.log("[PrismRosettaWorker] legislative_version_fetch_only_lane_started");
    } catch (error) {
      console.error("[PrismRosettaWorker] legislative_queue_start_failed", {
        error_code: stable_legiscan_failure_code(error),
      });
    }
    return;
  }
  if (is_legacy_genome_decomposition_conveyor_retired()) return;
  if (!legislative_version_queue_requested || legislative_version_queue_enabled) return;
  if (!legiscan_api_key_configured) {
    console.error(
      "[PrismRosettaWorker] legislative_queue_disabled_missing_legiscan_api_key",
    );
    return;
  }
  if (!legiscan_bill_text_probe_configured) {
    console.error(
      "[PrismRosettaWorker] legislative_queue_disabled_invalid_legiscan_bill_text_probe",
    );
    return;
  }

  console.log("[PrismRosettaWorker] legiscan_bill_text_probe_started", {
    document_id: legiscan_bill_text_probe_document_id,
  });
  try {
    await get_bill_text(legiscan_bill_text_probe_document_id);
  } catch (error) {
    const error_code = stable_legiscan_failure_code(error);
    console.error(
      "[PrismRosettaWorker] legislative_queue_disabled_legiscan_bill_text_probe_failed",
      { error_code },
    );
    schedule_legislative_provider_probe_retry(error_code);
    return;
  }

  if (shutting_down) {
    console.log(
      "[PrismRosettaWorker] legislative_queue_start_skipped_during_shutdown",
    );
    return;
  }
  if (legislative_probe_retry_timer) {
    clearTimeout(legislative_probe_retry_timer);
    legislative_probe_retry_timer = null;
  }
  try {
    start_legislative_version_queue_worker();
    legislative_version_queue_enabled = true;
  } catch (error) {
    console.error(
      "[PrismRosettaWorker] legislative_queue_start_failed",
      { error_code: stable_legiscan_failure_code(error) },
    );
    return;
  }
  console.log(
    "[PrismRosettaWorker] legislative_queue_credential_accepted",
    { document_id: legiscan_bill_text_probe_document_id },
  );
}

console.log("[PrismRosettaWorker] starting", {
  runtime_role: runtime_role.role,
  canary_queue_id,
  batch_queue_ids,
  render_git_commit: process.env.RENDER_GIT_COMMIT ?? null,
  render_service_id: process.env.RENDER_SERVICE_ID ?? null,
  legislative_version_queue_requested,
  legislative_version_queue_enabled,
  legislative_version_queue_recovery_scope,
  legislative_current_sources,
  legiscan_api_key_configured,
  legiscan_bill_text_probe_configured,
  legiscan_bill_text_probe_document_id:
    legiscan_bill_text_probe_configured
      ? legiscan_bill_text_probe_document_id
      : null,
});
start_prism_rosetta_queue_worker();
start_docket_bill_detail_derived_work_worker();
start_tribal_leadership_refresh();
start_native_nation_site_capture();
start_rosetta_generation_activation_queue_worker();
start_rosetta_generation_target_sync();
start_genome_version_admission_driver();
start_genome_rosetta_ingestion_driver();
start_genome_amendment_attachment_driver();
start_rosetta_generation_upgrade_worker();
start_civic_genome_final_source_reconciliation_worker();
if (!legislative_version_queue_recovery_scope) {
  start_current_result_observation_worker();
  current_result_observation_enabled = true;
}
const legislative_version_queue_startup = start_authorized_legislative_queue();
const docket_worker_startup = start_docket_workers().catch(error => {
  console.error("[DocketWorker] startup_failed", {
    error_code: stable_legiscan_failure_code(error),
  });
});

// Runs after every worker above registered its watched tables.
start_wake_pulse();

const keep_alive = setInterval(() => undefined, 60_000);

async function shutdown(signal: string): Promise<void> {
  if (shutting_down) return;
  shutting_down = true;
  console.log("[PrismRosettaWorker] shutdown_started", { signal });
  clearInterval(keep_alive);
  stop_wake_pulse();
  if (legislative_probe_retry_timer) {
    clearTimeout(legislative_probe_retry_timer);
    legislative_probe_retry_timer = null;
  }
  await Promise.all([legislative_version_queue_startup, docket_worker_startup]);
  await stop_docket_state_cache_warmer();
  await stop_docket_bill_activation_queue_worker();
  if (docket_loopback_server) {
    await new Promise<void>(resolve => docket_loopback_server!.close(() => resolve()));
    docket_loopback_server = null;
  }
  await wait_for_docket_state_refreshes();
  await Promise.all([
    stop_prism_rosetta_queue_worker(),
    stop_docket_bill_detail_derived_work_worker(),
    stop_tribal_leadership_refresh(),
    stop_native_nation_site_capture(),
    stop_rosetta_generation_activation_queue_worker(),
    stop_rosetta_generation_target_sync(),
    stop_genome_version_admission_driver(),
    stop_genome_rosetta_ingestion_driver(),
    stop_genome_amendment_attachment_driver(),
    stop_rosetta_generation_upgrade_worker(),
    stop_civic_genome_final_source_reconciliation_worker(),
    current_result_observation_enabled
      ? stop_current_result_observation_worker()
      : Promise.resolve(),
    legislative_version_queue_enabled
      ? stop_legislative_version_queue_worker()
      : Promise.resolve(),
  ]);
  await getPool().end();
  console.log("[PrismRosettaWorker] shutdown_complete", { signal });
  process.exit(0);
}

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.once("SIGINT", () => {
  void shutdown("SIGINT");
});
