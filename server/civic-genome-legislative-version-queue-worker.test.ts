import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, process_version, rosetta_fetch } = vi.hoisted(() => ({
  query: vi.fn(),
  process_version: vi.fn(),
  rosetta_fetch: vi.fn(),
}));

// Existing tests exercise retired algorithms as isolated fixtures only.
// This mock is never used by production; the runtime gate stays fail-closed.
vi.mock("./civic-genome-legacy-decomposition-retirement", () => ({
  is_legacy_genome_decomposition_conveyor_retired: () => false,
  assert_legacy_genome_decomposition_conveyor_available: () => {},
  assert_version_fetch_lane_available: () => {},
  is_version_fetch_lane_closed: () => false,
  is_version_fetch_only_lane_open: () => false,
  LEGISLATIVE_VERSION_FETCH_ONLY_INGESTED_CODE: "rosetta_v12_fetch_only_source_ingested",
}));

vi.mock("./db", () => ({
  query_with_diagnostics: query,
}));

vi.mock("./civic-genome-legislative-version-pipeline", () => ({
  LEGISLATIVE_VERSION_PROVIDER_SHARED_OUTAGE_ERROR_CODE:
    "legislative_version_provider_fallback_shared_service_unavailable",
  process_legislative_version: process_version,
}));

vi.stubGlobal("fetch", rosetta_fetch);

import {
  classify_hidden_rosetta_terminal_rejections,
  classify_legislative_version_failure,
  is_exact_docket_document_identifier,
  legislative_version_queue_recovery_contract_scope,
  legislative_version_retry_delay_seconds,
  is_legislative_version_shared_provider_outage,
  load_oldest_unbound_docket_identifiers,
  process_legislative_version_job,
  run_legislative_version_queue_cycle,
} from "./civic-genome-legislative-version-queue-worker";

const job = {
  queue_id: "11111111-1111-4111-8111-111111111111",
  bill_version_id: "22222222-2222-4222-8222-222222222222",
  source_document_key: "text:2064783:3298849",
  source_bill_id: 2064783,
  document_family: "text" as const,
  version_type: "introduced",
  prior_queue_state: "eligible" as const,
  attempt_count: 0,
  document_identifier: "docket:2064783:text:2064783:3298849",
  durable_content_recovery: false,
};

const provider_fallback_recovery_contract =
  "civic-genome-provider-copy-fallback-recovery-v1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ROSETTA_SUPABASE_URL", "https://rosetta.example.test");
  vi.stubEnv("ROSETTA_SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubEnv("LEGISLATIVE_VERSION_QUEUE_RECOVERY_CONTRACT_SCOPE", "");
  vi.stubEnv("LEGISLATIVE_VERSION_CURRENT_SOURCES_ENABLED", "false");
  query.mockResolvedValue({ rows: [] });
  rosetta_fetch.mockImplementation(async (input: string | URL | Request) => (
    String(input).includes("rosetta_classify_terminal_rejections_v1")
      ? new Response("0", { status: 200 })
      : new Response("[]", { status: 200 })
  ));
  process_version.mockResolvedValue({
    bill_version_id: job.bill_version_id,
    genome_bill_id: "33333333-3333-4333-8333-333333333333",
    source_document_key: job.source_document_key,
    source_bill_id: job.source_bill_id,
    document_family: job.document_family,
    version_type: job.version_type,
    rosetta_source_document_id: 41,
    extraction: {
      extraction_run_id: 51,
      engine_version: "rosetta-v3-deterministic-sql-2.1.0",
    },
    assembly: {
      assembly_run_id: "44444444-4444-4444-8444-444444444444",
    },
  });
});

describe("legislative version queue", () => {
  it("accepts only the exact allowlisted recovery contract scope", () => {
    expect(legislative_version_queue_recovery_contract_scope({})).toBeNull();
    expect(legislative_version_queue_recovery_contract_scope({
      LEGISLATIVE_VERSION_QUEUE_RECOVERY_CONTRACT_SCOPE:
        provider_fallback_recovery_contract,
    })).toBe(provider_fallback_recovery_contract);
    expect(() => legislative_version_queue_recovery_contract_scope({
      LEGISLATIVE_VERSION_QUEUE_RECOVERY_CONTRACT_SCOPE: "untrusted-contract",
    })).toThrow("legislative_version_queue_recovery_contract_scope_invalid");
  });

  it("scopes reconciliation and claims while skipping global Rosetta repairs", async () => {
    vi.stubEnv(
      "LEGISLATIVE_VERSION_QUEUE_RECOVERY_CONTRACT_SCOPE",
      provider_fallback_recovery_contract,
    );

    await run_legislative_version_queue_cycle();

    expect(rosetta_fetch).not.toHaveBeenCalled();
    const reconciliation_call = query.mock.calls.find(
      call => call[2]?.label === "legislative_version_queue_reconcile_completed",
    );
    expect(reconciliation_call).toBeTruthy();
    expect(String(reconciliation_call?.[0])).toContain(
      "version.receipt_json->>'source_fallback_recovery_contract' = $2",
    );
    expect(reconciliation_call?.[1][1]).toBe(
      provider_fallback_recovery_contract,
    );

    const claim_call = query.mock.calls.find(
      call => call[2]?.label === "legislative_version_queue_claim",
    );
    expect(claim_call).toBeTruthy();
    expect(String(claim_call?.[0])).toContain(
      "version.receipt_json->>'source_fallback_recovery_contract' = $8",
    );
    expect(claim_call?.[1][3]).toEqual([]);
    expect(claim_call?.[1][7]).toBe(provider_fallback_recovery_contract);
  });

  it("admits ordinary current sources without invoking retired repair controls", async () => {
    vi.stubEnv("LEGISLATIVE_VERSION_CURRENT_SOURCES_ENABLED", "true");
    await run_legislative_version_queue_cycle();
    expect(rosetta_fetch).not.toHaveBeenCalled();
    const claim = query.mock.calls.find(call => call[2]?.label === "legislative_version_queue_claim");
    expect(claim).toBeTruthy();
    expect(claim?.[1][2]).toBe(1);
    expect(claim?.[1][3]).toEqual([]);
    expect(claim?.[1][7]).toBeNull();
    expect(claim?.[1][8]).toBe(true);
    expect(claim?.[0]).toContain("not $9::boolean or not (coalesce(version.receipt_json");
  });
  it("uses bounded exponential retry timing", () => {
    expect(legislative_version_retry_delay_seconds(1)).toBe(30);
    expect(legislative_version_retry_delay_seconds(2)).toBe(60);
    expect(legislative_version_retry_delay_seconds(20)).toBe(3600);
  });

  it("accepts only exact source-bill-bound Docket document identities", () => {
    expect(is_exact_docket_document_identifier(
      "docket:2064783:text:2064783:3298849",
    )).toBe(true);
    expect(is_exact_docket_document_identifier(
      "docket:2064783:amendment:2064783:12345",
    )).toBe(true);
    expect(is_exact_docket_document_identifier(
      "docket:2064783:text:9999999:3298849",
    )).toBe(false);
    expect(is_exact_docket_document_identifier("docket:2064783:text:3298849")).toBe(false);
  });

  it("classifies hidden terminal runs through the bounded service control", async () => {
    rosetta_fetch.mockResolvedValueOnce(new Response("17", { status: 200 }));

    await expect(classify_hidden_rosetta_terminal_rejections()).resolves.toBe(17);

    expect(String(rosetta_fetch.mock.calls[0][0])).toBe(
      "https://rosetta.example.test/rest/v1/rpc/rosetta_classify_terminal_rejections_v1",
    );
    expect(rosetta_fetch.mock.calls[0][1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ p_limit: 250 }),
    });
  });

  it("rejects an invalid terminal-classifier count", async () => {
    rosetta_fetch.mockResolvedValueOnce(new Response("251", { status: 200 }));

    await expect(classify_hidden_rosetta_terminal_rejections()).rejects.toThrow(
      "rosetta_terminal_classifier_invalid_response",
    );
  });

  it("loads the bounded Rosetta selector in its returned oldest-first order", async () => {
    rosetta_fetch.mockResolvedValueOnce(new Response(JSON.stringify([
      {
        source_document_id: 46,
        document_identifier: "docket:1994334:text:1994334:3157683",
        registered_at: "2026-08-05T22:35:55.418674+00:00",
      },
      {
        source_document_id: 70,
        document_identifier: "docket:2073426:amendment:2073426:282585",
        registered_at: "2026-08-05T22:41:36.027414+00:00",
      },
    ]), { status: 200 }));

    await expect(load_oldest_unbound_docket_identifiers()).resolves.toEqual([
      "docket:1994334:text:1994334:3157683",
      "docket:2073426:amendment:2073426:282585",
    ]);

    expect(rosetta_fetch).toHaveBeenCalledTimes(1);
    expect(String(rosetta_fetch.mock.calls[0][0])).toBe(
      "https://rosetta.example.test/rest/v1/rpc/rosetta_unbound_docket_source_documents_v1",
    );
    expect(rosetta_fetch.mock.calls[0][1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ p_limit: 100 }),
    });
  });

  it("rejects a Rosetta selector response whose identity crosses source bills", async () => {
    rosetta_fetch.mockResolvedValueOnce(new Response(JSON.stringify([{
      source_document_id: 46,
      document_identifier: "docket:1994334:text:2073426:3157683",
      registered_at: "2026-08-05T22:35:55.418674+00:00",
    }]), { status: 200 }));

    await expect(load_oldest_unbound_docket_identifiers()).rejects.toThrow(
      "rosetta_unbound_docket_selector_identity_invalid",
    );
  });

  it("classifies source and structural contract failures as terminal", () => {
    expect(classify_legislative_version_failure({
      error: new Error("legislative_version_source_format_unsupported"),
      prior_attempt_count: 0,
    })).toMatchObject({
      queue_state: "permanent_failure",
      failure_class: "deterministic_contract",
      terminal: true,
      retry_delay_seconds: 0,
    });

    expect(classify_legislative_version_failure({
      error: new Error("rosetta_completed_run_has_no_objects"),
      prior_attempt_count: 0,
    })).toMatchObject({
      queue_state: "permanent_failure",
      failure_class: "deterministic_contract",
      terminal: true,
    });

    expect(classify_legislative_version_failure({
      error: new Error(
        "legislative_version_rosetta_content_registration_failed:400:source_content_hash_mismatch",
      ),
      prior_attempt_count: 0,
    })).toMatchObject({
      queue_state: "permanent_failure",
      failure_class: "deterministic_contract",
      terminal: true,
    });
  });

  it("retries transient failures and eventually preserves an unknown terminal state", () => {
    expect(classify_legislative_version_failure({
      error: new Error("legislative_version_source_fetch_failed:503"),
      prior_attempt_count: 0,
    })).toMatchObject({
      queue_state: "degraded",
      failure_class: "transient",
      terminal: false,
      retry_delay_seconds: 30,
    });

    expect(classify_legislative_version_failure({
      error: new Error("unexpected_runtime_failure"),
      prior_attempt_count: 4,
    })).toMatchObject({
      queue_state: "permanent_failure",
      failure_class: "unknown",
      terminal: true,
      retry_delay_seconds: 0,
    });
  });

  it("recognizes only the stable shared-provider outage code", () => {
    expect(is_legislative_version_shared_provider_outage(new Error(
      "legislative_version_provider_fallback_shared_service_unavailable",
    ))).toBe(true);
    expect(is_legislative_version_shared_provider_outage(new Error(
      "legislative_version_provider_fallback_hash_mismatch",
    ))).toBe(false);
    expect(is_legislative_version_shared_provider_outage(new Error(
      "legislative_version_provider_fallback_document_id_mismatch",
    ))).toBe(false);
    expect(is_legislative_version_shared_provider_outage(new Error(
      "legislative_version_provider_fallback_document_unavailable",
    ))).toBe(false);
  });

  it("processes only the exact queued bill-version identity", async () => {
    await process_legislative_version_job(job);

    expect(process_version).toHaveBeenCalledTimes(1);
    expect(process_version).toHaveBeenCalledWith(job.bill_version_id);
    expect(query).toHaveBeenCalledTimes(1);
    expect(String(query.mock.calls[0][0])).toContain("queue_state = 'completed'");
    expect(query.mock.calls[0][1][0]).toBe(job.queue_id);
  });

  it("prioritizes current Docket sessions while preserving source-host backpressure", async () => {
    await run_legislative_version_queue_cycle();

    const claim_sql = query.mock.calls
      .map(call => String(call[0]))
      .find(sql => sql.includes("with current_sessions as"));
    expect(claim_sql).toBeTruthy();
    expect(claim_sql).toContain("select distinct state, session_id::text as session_key");
    expect(claim_sql).toContain("join public.civic_genome_bill bill");
    expect(claim_sql).toContain("left join current_sessions current_session");
    expect(claim_sql).toContain("current_session.state = bill.state_code");
    expect(claim_sql).toContain("current_session.session_key = bill.session_key");
    expect(claim_sql).toContain("(current_session.state is not null) desc");
    expect(claim_sql).toContain("source_host.last_attempt_at asc nulls first");
    expect(claim_sql).toContain("source_host.blocked_until");
    expect(claim_sql).toContain("queue.next_attempt_at < 'infinity'::timestamptz");
    expect(claim_sql).toContain("split_part(lower(document.source_url), '/', 3)");
    expect(claim_sql).toContain("version.processing_state not in ('verified', 'verified_with_findings')");
    expect(claim_sql).toContain("queue.queue_state = 'permanent_failure'");
    expect(claim_sql).toContain("rosetta_identity.document_identifier = any($4::text[])");
    expect(claim_sql).toContain("array_position($4::text[], rosetta_identity.document_identifier)");
    expect(claim_sql).toContain("'durable_content_recovery_v1'");
    expect(claim_sql).toContain("'contract', $5::text");
    expect(claim_sql).toContain("recovery_state.prior_recovery_attempts < $6::integer");
    expect(claim_sql).toContain("make_interval(secs => $7::integer)");
    expect(claim_sql).toContain(
      "version.receipt_json->>'source_fallback_recovery_contract' = $8",
    );
    expect(claim_sql).toContain("'attempt_ordinal'");
    expect(claim_sql).toContain("candidate.prior_recovery_attempts + 1");
    expect(claim_sql).not.toContain("and not (\n            coalesce(version.receipt_json");
    expect(claim_sql).toContain("for update of queue, version skip locked");

    const claim_call = query.mock.calls.find(
      call => call[2]?.label === "legislative_version_queue_claim",
    );
    expect(claim_call?.[1][7]).toBeNull();

    const currentSessionOrder = claim_sql.indexOf("(current_session.state is not null) desc");
    const hostFairnessOrder = claim_sql.indexOf("source_host.last_attempt_at asc nulls first");
    expect(currentSessionOrder).toBeGreaterThanOrEqual(0);
    expect(hostFairnessOrder).toBeGreaterThan(currentSessionOrder);
    expect(claim_sql).not.toContain("currency.is_current");
    expect(claim_sql).not.toContain("newer.stage_rank > version.stage_rank");
    expect(claim_sql).not.toContain("newer.provider_sequence > version.provider_sequence");
  });

  it("continues ordinary queue claims when the supplemental Rosetta selector is unavailable", async () => {
    rosetta_fetch
      .mockResolvedValueOnce(new Response("0", { status: 200 }))
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }));

    await expect(run_legislative_version_queue_cycle()).resolves.toBeUndefined();

    expect(query.mock.calls.some(call => String(call[0]).includes("candidate as materialized"))).toBe(true);
  });

  it("preserves queue and version failure receipts for real pipeline failures", async () => {
    process_version.mockRejectedValue(new Error("legislative_version_source_fetch_failed:503"));

    await process_legislative_version_job(job);

    expect(query).toHaveBeenCalledTimes(2);
    expect(String(query.mock.calls[0][0])).toContain("queue_state = $2");
    expect(query.mock.calls[0][1][1]).toBe("degraded");
    expect(query.mock.calls[0][1][2]).toBe("transient");
    expect(query.mock.calls[0][1][3]).toBe("legislative_version_source_fetch_failed:503");
    expect(String(query.mock.calls[1][0])).toContain("processing_state = 'failed'");
  });

  it("does not mark an assembled bill failed when only completion bookkeeping fails", async () => {
    query.mockRejectedValueOnce(new Error("legislative_version_queue_complete query timed out after 5000ms"));

    await expect(process_legislative_version_job(job)).resolves.toBeUndefined();

    expect(process_version).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls.some(call => String(call[0]).includes("processing_state = 'failed'"))).toBe(false);
  });

  it("pauses and releases a claimed row without consuming an attempt on a shared provider outage", async () => {
    const outage_job = {
      ...job,
      prior_queue_state: "degraded" as const,
      attempt_count: 1,
    };
    process_version.mockRejectedValue(new Error(
      "legislative_version_provider_fallback_shared_service_unavailable",
    ));
    vi.useFakeTimers();
    query
      .mockRejectedValueOnce(new Error("pool acquire timed out after 1000ms"))
      .mockResolvedValueOnce({ rows: [{ queue_id: outage_job.queue_id }] });

    try {
      const processing = process_legislative_version_job(outage_job);
      await vi.runAllTimersAsync();
      await expect(processing).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }

    expect(query).toHaveBeenCalledTimes(2);
    const release_call = query.mock.calls[1];
    expect(release_call[2]?.label).toBe(
      "legislative_version_queue_release_shared_provider_outage",
    );
    expect(String(release_call[0])).not.toContain("attempt_count = attempt_count + 1");
    expect(String(release_call[0])).toContain("with released as");
    expect(String(release_call[0])).toContain("queue.locked_by is null");
    expect(release_call[1][1]).toBe("degraded");
    expect(release_call[1][3]).toBe(outage_job.attempt_count);
    expect(query.mock.calls.some(call => String(call[0]).includes("processing_state = 'failed'"))).toBe(false);

    query.mockClear();
    await run_legislative_version_queue_cycle();
    expect(query).not.toHaveBeenCalled();
  });
});

it.each(["certification_receipt_missing", "live_rule_http_404", "hold_receipt_present", "failure_receipts_present", "decomposition_not_decomposed", "genome_assembly_adapter_unavailable"])("holds V12 %s without consuming attempts or starting another pass", async status => {
 process_version.mockRejectedValueOnce(new Error(`rosetta_v12_${status}`));
 await process_legislative_version_job(job);
 expect(process_version).toHaveBeenCalledOnce();
 expect(query).toHaveBeenCalledOnce();
 const sql = query.mock.calls[0][0];
 expect(sql).toContain("'infinity'::timestamptz");
 expect(sql).toContain("awaiting_current_result");
 expect(sql).not.toContain("attempt_count = attempt_count + 1");
 expect(sql).not.toContain("processing_state = 'failed'");
});


it.each([
  ["legislative_amendment_attachment_unresolved:exact_target_version_ambiguous", "awaiting_amendment_attachment"],
  ["legislative_amendment_attachment_state_unresolved", "awaiting_amendment_attachment"],
  ["legislative_amendment_base_content_unavailable", "awaiting_amendment_base"],
  ["legislative_amendment_delta_execution_contract_unavailable", "awaiting_delta_executor"],
])("parks amendment dependency %s without consuming a queue attempt", async (errorCode, failureClass) => {
  process_version.mockRejectedValueOnce(new Error(errorCode));
  await process_legislative_version_job({ ...job, document_family: "amendment" });

  expect(process_version).toHaveBeenCalledOnce();
  expect(query).toHaveBeenCalledTimes(2);
  const queueSql = String(query.mock.calls[0][0]);
  const versionSql = String(query.mock.calls[1][0]);
  expect(queueSql).toContain("next_attempt_at='infinity'::timestamptz");
  expect(queueSql).not.toContain("attempt_count = attempt_count + 1");
  expect(query.mock.calls[0][1][1]).toBe(failureClass);
  expect(versionSql).toContain("processing_state='source_ingested'");
  expect(versionSql).not.toContain("processing_state = 'failed'");
});
