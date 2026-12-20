import { describe, expect, it } from "vitest";
import { read_access_level, write_access_level, access_levels_enabled, is_access_level } from "./user-access-level";

const ON = { LIGHTHOUSE_ACCESS_LEVELS: "true" } as NodeJS.ProcessEnv;

function recorder(rows: Array<{ access_level: string }> = []) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    query: async <T>(sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return { rows: rows as unknown as T[] };
    },
  };
}

describe("account access level (login plan step 6)", () => {
  it("is off unless the env is exactly true, and then reads and writes nothing", async () => {
    expect(access_levels_enabled({} as NodeJS.ProcessEnv)).toBe(false);
    const runner = recorder();
    expect(await read_access_level(1, runner, {} as NodeJS.ProcessEnv)).toBeNull();
    await expect(write_access_level(1, "advocate", runner, {} as NodeJS.ProcessEnv)).rejects.toThrow("access_levels_not_enabled");
    expect(runner.calls).toHaveLength(0);
  });

  it("reads guided when nothing was chosen, and the stored choice otherwise", async () => {
    expect(await read_access_level(1, recorder([]), ON)).toBe("guided");
    expect(await read_access_level(1, recorder([{ access_level: "professional" }]), ON)).toBe("professional");
    expect(await read_access_level(1, recorder([{ access_level: "admin" }]), ON)).toBe("guided");
  });

  it("writes only the three levels, never admin, and only to the access level table", async () => {
    const runner = recorder();
    expect(await write_access_level(7, "advocate", runner, ON)).toBe("advocate");
    expect(runner.calls[0].params).toEqual([7, "advocate"]);
    expect(runner.calls[0].sql).toContain("public.user_access_level");
    expect(runner.calls[0].sql).not.toMatch(/public\.users\b/);
    await expect(write_access_level(7, "admin" as never, runner, ON)).rejects.toThrow("access_level_invalid");
    expect(is_access_level("admin")).toBe(false);
  });
});
