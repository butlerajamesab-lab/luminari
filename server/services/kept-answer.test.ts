import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kept_answer } from "./kept-answer";

const LIMITS = { fresh_ms: 1_000, oldest_ms: 5_000, retry_ms: 500 };

describe("an answer kept for everyone", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is read once for people who ask at the same time, and again only when it is old", async () => {
    let reads = 0;
    const answer = kept_answer(async () => ({ read: ++reads }), LIMITS);
    expect(await Promise.all([answer(), answer(), answer()])).toEqual([{ read: 1 }, { read: 1 }, { read: 1 }]);
    vi.advanceTimersByTime(1_000);
    expect(await answer()).toEqual({ read: 1 });

    vi.advanceTimersByTime(1);
    expect(await answer()).toEqual({ read: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(await answer()).toEqual({ read: 2 });
  });

  it("waits for a new copy once the old one is past its limit", async () => {
    let reads = 0;
    const answer = kept_answer(async () => ({ read: ++reads }), LIMITS);
    await answer();
    vi.advanceTimersByTime(5_001);
    expect(await answer()).toEqual({ read: 2 });
  });

  it("gives the old copy while reads fail, and never past its limit", async () => {
    const read = vi.fn<() => Promise<{ read: number }>>().mockResolvedValueOnce({ read: 1 }).mockRejectedValue(new Error("too slow"));
    const answer = kept_answer(read, LIMITS);
    await answer();
    vi.advanceTimersByTime(2_000);
    expect(await answer()).toEqual({ read: 1 });
    await vi.advanceTimersByTimeAsync(3_001);
    await expect(answer()).rejects.toThrow("too slow");
  });

  it("doesn't try again straight after a failure, then does", async () => {
    const read = vi.fn<() => Promise<{ read: number }>>().mockRejectedValueOnce(new Error("too slow")).mockResolvedValue({ read: 2 });
    const answer = kept_answer(read, LIMITS);
    await expect(answer()).rejects.toThrow("too slow");
    await expect(answer()).rejects.toThrow("too slow");
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(await answer()).toEqual({ read: 2 });
  });
});
