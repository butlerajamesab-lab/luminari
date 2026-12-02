import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  LEGISCAN_PREPARATION_LOCK_ERROR,
  assert_paid_legiscan_requests_allowed,
  paid_legiscan_requests_allowed,
} from "./legiscan-preparation-lock";
import {
  get_session_list, get_master_list, get_bill, get_bill_text, get_amendment,
} from "./services/legiscan";
import { reserve_legiscan_api_request } from "./legiscan-api-budget";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("archive preparation lock", () => {
  it("leaves normal policy unchanged when not configured", () => {
    expect(paid_legiscan_requests_allowed({})).toBe(true);
    expect(paid_legiscan_requests_allowed({
      GENOME_CORPUS_PREPARATION_ONLY: "false", LEGISCAN_PAID_REQUESTS_ENABLED: "true",
    })).toBe(true);
  });

  it.each([
    { GENOME_CORPUS_PREPARATION_ONLY: "true" },
    { GENOME_CORPUS_PREPARATION_ONLY: "true", LEGISCAN_PAID_REQUESTS_ENABLED: "true" },
    { GENOME_CORPUS_PREPARATION_ONLY: "malformed" },
    { GENOME_CORPUS_PREPARATION_ONLY: "" },
    { LEGISCAN_PAID_REQUESTS_ENABLED: "false" },
    { LEGISCAN_PAID_REQUESTS_ENABLED: "" },
    { LEGISCAN_PAID_REQUESTS_ENABLED: "malformed" },
  ])("refuses explicit deny or invalid policy %j", env => {
    expect(paid_legiscan_requests_allowed(env)).toBe(false);
    expect(() => assert_paid_legiscan_requests_allowed(env)).toThrow(LEGISCAN_PREPARATION_LOCK_ERROR);
  });

  it("refuses every authenticated transport operation with a configured key, before fetch or reservation", async () => {
    vi.stubEnv("GENOME_CORPUS_PREPARATION_ONLY", "true");
    vi.stubEnv("LEGISCAN_PAID_REQUESTS_ENABLED", "true");
    vi.stubEnv("LEGISCAN_API_KEY", "test-fixture-only");
    const fetch_mock = vi.fn();
    vi.stubGlobal("fetch", fetch_mock);
    const results = await Promise.allSettled([
      get_session_list("WA"), get_master_list(1), get_bill(1), get_bill_text(1), get_amendment(1),
    ]);
    expect(results).toHaveLength(5);
    for (const result of results) {
      expect(result.status).toBe("rejected");
      if (result.status === "rejected") {
        expect(result.reason.message).toBe(LEGISCAN_PREPARATION_LOCK_ERROR);
      }
    }
    expect(fetch_mock).not.toHaveBeenCalled();
    await expect(reserve_legiscan_api_request("get_bill_text")).rejects.toThrow(LEGISCAN_PREPARATION_LOCK_ERROR);
  });

  it("refuses before requesting credentials when the key is absent", async () => {
    vi.stubEnv("LEGISCAN_PAID_REQUESTS_ENABLED", "false");
    vi.stubEnv("LEGISCAN_API_KEY", "");
    await expect(get_bill(1)).rejects.toThrow(LEGISCAN_PREPARATION_LOCK_ERROR);
  });

  it("keeps normal budget enforcement and blocks freshness startup in preparation mode", () => {
    const transport = readFileSync(new URL("./services/legiscan.ts", import.meta.url), "utf8");
    const worker = readFileSync(new URL("./prism-rosetta-worker.ts", import.meta.url), "utf8");
    expect(transport.indexOf("assert_paid_legiscan_requests_allowed();")).toBeLessThan(
      transport.indexOf('required_env("LEGISCAN_API_KEY")'),
    );
    expect(transport).toContain("await reserve_legiscan_api_request(op, reserve_options);");
    expect(worker).toContain("docket_live_freshness_blocked_for_preparation");
    expect(worker).toContain("if (activation_queue_requested) require_docket_archive_canary_queue_ids();");
    expect(worker).toContain("if (!paid_legiscan_requests_allowed()) return;");
  });
});
