import { background_feature_enabled } from "./runtime-role";
import { is_genome_rosetta_publication_quarantined } from "./civic-genome-rosetta-publication-quarantine";
import {
  observe_rosetta_platform_target,
  read_rosetta_platform_current_target,
  type platform_target_observation,
} from "./rosetta-platform-current-target";

const DEFAULT_INTERVAL_MS = 30_000;
const MIN_INTERVAL_MS = 5_000;
const MAX_INTERVAL_MS = 300_000;
let timer: NodeJS.Timeout | null = null;
let running = false;
let stopped = false;

/** Read-only platform observation. No bill version is needed to discover
 * which runtime Rosetta selected. Selection is not release authorization.
 * This function is available to diagnostics without enabling any writer. */
export async function inspect_rosetta_generation_target(): Promise<platform_target_observation> {
  const read = await read_rosetta_platform_current_target();
  if (!read.ok) throw new Error(read.reason);
  return observe_rosetta_platform_target(read.target);
}

function enabled(): boolean {
  return !is_genome_rosetta_publication_quarantined()
    && background_feature_enabled("ROSETTA_GENOME_TARGET_SYNC_ENABLED");
}

function interval_ms(): number {
  const parsed = Number.parseInt(process.env.ROSETTA_GENOME_TARGET_SYNC_MS ?? "", 10);
  if (!Number.isFinite(parsed)) return DEFAULT_INTERVAL_MS;
  return Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, parsed));
}

/** Retain the legacy scheduling surface, but remove the engine-specific,
 * uninstalled observer call. Until a separately approved platform release
 * admission contract is installed, this path is observation-only even if
 * the worker is later enabled. It MUST NOT overwrite the admitted target. */
export async function sync_rosetta_generation_target_once(): Promise<void> {
  if (is_genome_rosetta_publication_quarantined()) return;
  if (running || stopped) return;
  running = true;
  try {
    const observation = await inspect_rosetta_generation_target();
    console.log("[RosettaGenerationTarget] observed_not_admitted", observation);
  } catch (error) {
    console.error("[RosettaGenerationTarget] observation_failed", {
      error_class: error instanceof Error ? error.name : "unknown",
      error_message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
  } finally {
    running = false;
  }
}

export function start_rosetta_generation_target_sync(): void {
  if (timer || !enabled()) return;
  stopped = false;
  const delay = interval_ms();
  console.log("[RosettaGenerationTarget] observation_only_started", { interval_ms: delay });
  void sync_rosetta_generation_target_once();
  timer = setInterval(() => void sync_rosetta_generation_target_once(), delay);
  timer.unref?.();
}

export function stop_rosetta_generation_target_sync(): void {
  stopped = true;
  if (timer) clearInterval(timer);
  timer = null;
}
