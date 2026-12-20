/**
 * Login plan step 6: the level a person picks when creating an account
 * (decided by Alexander 2026-12-07). Off unless the build sets
 * VITE_LIGHTHOUSE_ACCESS_LEVELS to exactly "true".
 */
export type access_level_choice = "guided" | "advocate" | "professional";

export const ACCESS_LEVEL_CHOICES: Array<{ value: access_level_choice; label: string; description: string }> = [
  { value: "guided", label: "I'm looking for help", description: "For yourself or your family." },
  { value: "advocate", label: "I help someone through it", description: "An advocate, a friend, a nonprofit or an advocacy group." },
  { value: "professional", label: "I'm a professional", description: "A lawyer, government staff or a legislator." },
];

const PENDING_KEY = "luminari_pending_access_level";

export function access_levels_ui_enabled(environment: Record<string, string | boolean | undefined>): boolean {
  return environment.VITE_LIGHTHOUSE_ACCESS_LEVELS === "true";
}

export function is_access_level_choice(value: unknown): value is access_level_choice {
  return value === "guided" || value === "advocate" || value === "professional";
}

type storage_like = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const default_storage = (): storage_like | null => (typeof window === "undefined" ? null : window.localStorage);

export function save_pending_access_level(level: access_level_choice, storage = default_storage()): void {
  try { storage?.setItem(PENDING_KEY, level); } catch { /* storage blocked: nothing kept */ }
}

export function read_pending_access_level(storage = default_storage()): access_level_choice | null {
  try {
    const value = storage?.getItem(PENDING_KEY);
    return is_access_level_choice(value) ? value : null;
  } catch {
    return null;
  }
}

export function clear_pending_access_level(storage = default_storage()): void {
  try { storage?.removeItem(PENDING_KEY); } catch { /* nothing to clear */ }
}
