# Actual registration-spine acceptance — 2026-11-28

Scope: disposable Supabase preview for PR #917 (project anfukwawlqfwvdawyjob), tested head c8355082e7e858a4e84a40ff5c347c50fb031280. No production writes. Production and preview function definitions matched by MD5:
- register_docket_legislative_version_spine(integer,boolean): e8e33e853cb5115acc4404bd6e6f8196
- process_docket_bill_detail_derived_work_v1(integer,timestamptz): 71e1aa6b5c5c8478fa0ddd5a96428cea

## Method

In a single explicit rollback transaction, verify empty fixture database and matching spine fingerprint; apply the exact checkpoint proposal; reuse the real Docket metadata fixtures and canonical identity insertion from supabase/verification/20261122_docket_amendment_base_evidence_v1_real_bills.verify.sql (OK SB206, IN HB1348, CO SB015). Do not call the old enqueue=true path in setup. Register source-only through the actual spine, then claim, process and complete any active derived-work records using the actual outbox functions. Assert no active derived work and no preexisting queue entries. Invoke the bounded checkpoint window with batch 5 and scan 500.

The preview initially contained no admitted target. To establish the test prerequisite, seed a synthetic target inside the rollback transaction, temporarily disabling only the target-write quarantine trigger during that fixture insertion; reenable it before any registration. No live Rosetta endpoint was called. The fixture target is not an admission or promotion of any actual engine.

## Executed acceptance receipt

```json
{"bills":3,"queue_rows":30,"actual_spine":true,"first_window":{"failed":0,"status":"processed","enqueued":30,"revision":1,"selected":3,"idle_sweep":false,"next_cursor":null,"window_count":3,"sweep_complete":true,"registered_bills":3,"sweep_had_failure":false,"registered_documents":38},"source_documents":38,"no_bare_amendment":true,"replay_queue_unchanged":true}
```

Post-rollback verification: 0 Genome bills, 0 targets, 0 queue rows, checkpoint absent, target quarantine enabled (O). All test writes rolled back. Source count 38 includes eight withheld amendments, not 38 queue entries. Repeated bounded invocation selected zero previously queued bills and preserved queue count.

## Limits

Three real legislative metadata fixtures (not full legislative PDFs, decomposition, assembly, or Prism validation); actual registration spine and outbox, not a stand-in. Concurrent sessions and timeout behavior were independently tested in the PostgreSQL 17 CI fixture using a stand-in spine. This does not establish cross-database Rosetta identity or production performance. The worker runtime database role, migration installation, explicit feature activation, and post-deployment measurements remain separate gates. The existing owner-only checkpoint proposal does not expand service_role target privileges.
