# Bounded Genome admission — candidate only (2026-11-28)

Base: 09b82270f55a6c1ff5faa573bc2e8e06cdae05fb. Existing runtime, authority views, migrations, worker flags and production data are unchanged.

## Evidence
- Existing admission SQL starts at Genome bill identity, applies queue and derived-work exclusions and usable-document predicates, and limits only the result. Production EXPLAIN estimated 207,254 rows in the underlying index scan and 89,359 qualifying rows before LIMIT 20; estimates are not measured reads.
- Read-only production EXPLAIN ANALYZE of a materialized 500-row keyset-window prototype: 500 actual rows scanned, 17.086 ms execution, 5,604 shared hits and 6 shared reads; zero eligible in that window. Not an apples-to-apples benchmark or proof for all windows.
- Exact candidate SQL was run against read-only synthetic VALUES/CTE fixtures on PostgreSQL: cursors null, 1, 4, 7, 8 gave respectively candidate IDs [0,1], [3,4], [7,8], [8], [] (batch 2/window 4). This confirms a sample of cursor semantics, not runtime acceptance.
- The PGlite regression executes the candidate SQL including an intermediate empty window and changed queue state. CI execution is required.
- Production Docket derived-work outbox: 175,058 completed, no other states returned. Its processor calls register_docket_legislative_version_spine(source,false), so it cannot replace the generation-gated admission call with enqueue=true.
- Production version indexes include (genome_bill_id,source_document_key) but none beginning with (source_bill_id,source_document_key). The current authority view has materialized CTEs, a 24-hour freshness rule and first-100-bills per jurisdiction cache. Do not relax those rules as a performance change.

## Next integration gate
1. Introduce a Genome-owned durable cursor, not Atlas's stream cursor or a projection checkpoint. Do not create a competing registration queue. Persist cursor only after processing selected rows; use a fenced lease/compare-and-set revision to prevent concurrent writers from skipping work. On interruption, replay from the last committed cursor through the existing idempotent spine. Failed registrations must remain retryable or be durably receipted before advancing.
2. Preserve the selected/admitted generation identity check, no-bare-amendment guard, provider policy, and existing registration function. Do not modify completed/permanent failure queue state. Revalidate before processing if target changes mid-cycle.
3. An intermediate empty window is not idle: advance and keep scanning. At sweep end, wrap and apply idle backoff only after an entirely idle sweep. Verify wake behavior on landed detail changes, and avoid falsely nudging downstream workers when only scanning.
4. Test multiple replicas, crash before and after registration/cursor commit, failure in the middle of a batch, dense/sparse windows, new records behind the cursor, invalid identity, end-of-sweep and restart. Establish explicit bounded scan and latency budgets.
5. Separately evaluate a nonunique index on civic_genome_bill_version(source_bill_id,source_document_key) with disposable PostgreSQL plans, including before/after semantics and write cost. Do not create an index in production on the basis of estimates alone. Keep current authority semantics unchanged until separately reviewed.
6. Do not enable or merge this draft as a runtime fix until the durable integration and tests are complete. No production changes authorized by this receipt.
