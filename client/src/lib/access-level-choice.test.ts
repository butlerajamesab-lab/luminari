import { describe, expect, it } from "vitest";
import {
  ACCESS_LEVEL_CHOICES,
  access_levels_ui_enabled,
  clear_pending_access_level,
  read_pending_access_level,
  save_pending_access_level,
} from "./access-level-choice";

function memory_storage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

describe("access level choice at sign-up", () => {
  it("is off unless the build sets exactly true", () => {
    expect(access_levels_ui_enabled({})).toBe(false);
    expect(access_levels_ui_enabled({ VITE_LIGHTHOUSE_ACCESS_LEVELS: "true" })).toBe(true);
  });

  it("offers guided, advocate and professional, never admin", () => {
    expect(ACCESS_LEVEL_CHOICES.map((choice) => choice.value)).toEqual(["guided", "advocate", "professional"]);
  });

  it("keeps the choice until the first signed-in visit, and ignores anything else stored", () => {
    const storage = memory_storage();
    save_pending_access_level("advocate", storage);
    expect(read_pending_access_level(storage)).toBe("advocate");
    clear_pending_access_level(storage);
    expect(read_pending_access_level(storage)).toBeNull();
    storage.setItem("luminari_pending_access_level", "admin");
    expect(read_pending_access_level(storage)).toBeNull();
  });
});
