import { afterEach, describe, expect, it, vi } from "vitest";

/** The made-up reason stands in for a database error that repeats a stored value. */
const REASON = "made-up reason that repeats a stored value";
const outside = vi.hoisted(() => ({ notices: [] as { title: string; content: string }[] }));
vi.mock("./_core/notification", () => ({
  notifyOwner: async (notice: { title: string; content: string }) => { outside.notices.push(notice); return true; },
}));
vi.mock("./engines/export-spine-engine", () => ({
  create_export_run: async () => ({ run_id: 1 }),
  execute_export_run: async () => { throw new Error(REASON); },
}));
vi.mock("./governance-log.ts", () => ({ verifyGovernanceChain: async () => { throw new Error(REASON); } }));

import { startChainVerificationCron, stopChainVerificationCron } from "./chain-verification-cron";
import { trigger_manual_quarterly_export } from "./quarterly-export-cron";

afterEach(() => { stopChainVerificationCron(); outside.notices.length = 0; vi.restoreAllMocks(); });

describe("a notice that something failed", () => {
  /** The reason itself is saved with the export run, for the admin (execute_export_run's own catch). */
  it("says an export failed in plain words, and gives the log only the kind of error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await trigger_manual_quarterly_export().catch(() => undefined);
    await vi.waitFor(() => expect(outside.notices).toHaveLength(1));
    expect(outside.notices[0].content).toContain("The export failed. See Lighthouse.");
    expect(JSON.stringify(outside.notices)).not.toContain(REASON);
    expect(log.mock.calls.flat().map(String).join(" ")).toContain("export FAILED: Error at ");
    expect(log.mock.calls.flat().map(String).join(" ")).not.toContain(REASON);
  });

  it("says the chain check didn't finish, and leaves the reason in the server's log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    startChainVerificationCron({ intervalMinutes: 60, enabled: true });
    await vi.waitFor(() => expect(outside.notices).toHaveLength(1));
    expect(outside.notices[0].content).toBe("The chain check didn't finish. The reason is in the server's log.");
    expect(log.mock.calls.flat().map(String).join(" ")).toContain(REASON);
  });
});
