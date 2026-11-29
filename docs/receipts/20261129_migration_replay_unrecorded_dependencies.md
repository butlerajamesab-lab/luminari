# Unrecorded production dependencies discovered by migration recovery

PR #922, staged replay run 46205836188, job 141168205510: all 647 ledger-matched migrations replayed successfully; original parity backfill then failed on civic_genome_legislative_version_queue_queue_state_check because held was absent. This is a baseline failure before candidate execution.

Read-only live Lighthouse catalog evidence:
- queue_state constraint includes eligible, submitted, completed, degraded, permanent_failure, held.
- 158953 rows with queue_state=held and last_failure_class=provider_budget_policy_hold at inspection.
- civic_genome_bill_version_no_bare_amendment_v1 constraint trigger enabled O, DEFERRABLE INITIALLY DEFERRED.
- zz_version_queue_admission_policy_v1 enabled O.
- docket_amendment_base_evidence_v1(integer) and docket_amendment_base_receipt exist.
- 20261121110000, 20261121113000, 20261122120000 absent from captured live ledger. Object presence is not proof of exact migration execution; function fingerprints and data-side effects still require reconciliation.

The 647-identity audit remains unchanged. A second disposable replay adds the exact three existing repository files in chronological order (650 files total), then compares original versus CTE backfill and lints. This is an explicitly separate dependency scenario, not an alteration of the captured production ledger or authorization to apply the three files in production.

Do not rerun the hold migration on live rows, remove a hold, disable a guard, or mark a migration applied solely on object presence. All 17 unrecorded candidates require separate evidence and disposition before restoring automatic deployment.
