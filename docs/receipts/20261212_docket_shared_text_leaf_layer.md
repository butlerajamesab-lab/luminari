# Docket shared text-leaf layer: proposal receipt (2026-12-12)

Rule followed: build on top of what exists, never beside it (Alexander, 2026-12-12).

## Problem
`docket_current_authoritative_source_v1` reads `docket_bill_state_cache` (frozen 2026-11-20, warmer retired) through a 24-hour filter, so it returns 0 rows. It is also the gate the Rosetta enqueue trigger and the legislative version pipeline read, and the Civic Genome is unplugged from Rosetta on purpose.

## Existing views checked first
This is the exact read-only query that produced the 26 views (run on live Lighthouse, 2026-12-12):

```sql
select n.nspname, c.relname, c.relkind,
  pg_get_viewdef(c.oid) ilike '%civic_genome_bill_version%' as reads_versions,
  pg_get_viewdef(c.oid) ilike '%docket_bill_source_document%' as reads_docs,
  pg_get_viewdef(c.oid) ilike '%docket_bill_detail_cache%' as reads_detail,
  pg_get_viewdef(c.oid) ilike '%docket_bill_state_cache%' as reads_cache,
  pg_get_viewdef(c.oid) ilike '%predecessor_bill_version_id%' as leaf_logic
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('v','m') and n.nspname not in ('pg_catalog','information_schema','compat')
  and (c.relname ilike 'docket%' or c.relname ilike 'civic_genome%'
       or c.relname ilike '%current%' or c.relname ilike '%latest%')
order by 2;
```

The scope is views named docket, civic_genome, current or latest, in any schema except catalogs and `compat`. Seven of them are docket-named, which matches Luminar's count of 7. Only `docket_current_authoritative_source_v1` reads the source documents, detail records and genome versions together and applies the lineage-leaf rule. The earlier version of this PR repeated that logic beside it. This revision removes the duplicate.

## What the proposal does
1. It moves the gate's own `eligible` + `lineage_leaf` joins, unchanged, into one shared layer: `docket_bill_observed_text_leaf`.
2. It redefines `docket_current_authoritative_source_v1` on top of that layer, with the same columns and the same cache, activation and queue conditions.
3. It puts the cache-free reader `docket_current_source_genome_v1` on top of the same layer, adding the current-session rule. It has no cache and no clock, and every row carries `as_of`.
4. It adds one partial index on `civic_genome_bill_version (source_bill_id, source_document_key)` for text versions.

## Evidence
- The live gate definition matches the repo: md5 of `pg_get_viewdef` on live is `4a73661c0a422022837baa26968fd348`. Building `supabase/verification/docket_current_authoritative_source_v1_original_20261212.sql` in PGlite gives the same md5, and that file is lines 71-213 of `20261002061000_docket_quota_safe_current_window.sql`.
- **Row-for-row gate comparison on live (read-only):** `supabase/verification/docket_authority_gate_row_comparison_20261212.sql` inlines both definitions and lifts the 24-hour line in both. Result: old_only 0, new_only 0, old 3,291 rows, new 3,291 rows. The authority hash is included in the comparison. With the 24-hour line in place, both return 0 rows today.
- The reader uses the same joins and session rule as the earlier read-only check: 160,403 bills, 52 jurisdictions, one session each, Washington 3,411. The picked session matched the cache's session in 52 of 52.
- Test `server/docket-shared-text-leaf-layer-proposal.test.ts` (PGlite), 8 tests passing. They check the live md5, identical columns, identical rows, that the comparison script runs, that the lineage logic exists only in the layer, that the gate stays closed on a stale cache while the reader keeps returning rows, that the reader uses no cache and no clock, and that the rollback restores the gate's definition exactly.
- `server/docket-operational-authority.contract.test.ts` still passes.

## Applied (2026-12-12, 17:52 UTC, on Alexander's yes)
- Right before applying, I reran the live row-for-row comparison: 0 differences, 3,291 = 3,291.
- Recorded production version: `20261212175253` (`docket_shared_text_leaf_layer`).
- After applying: the gate still returns 0 rows, because the cache window is unchanged and the gate into Rosetta stays closed until the 100-bill run opens it with the Rosetta lane. The gate now reads from the layer. It still has 23 columns. The reader can be read by service_role only, not anon. The index exists.
- Speed: `select count(*) from docket_current_source_genome_v1 where state='WA'` returns 3,411 rows in 2.5 s and uses the new index (EXPLAIN ANALYZE).
- Undo: `supabase/verification/20261212175253_docket_shared_text_leaf_layer_ROLLBACK.sql`.

## Ledger
`supabase/migrations/20261212175253_docket_shared_text_leaf_layer.sql` is byte-identical to the SQL production recorded for version `20261212175253`: statements_md5 `65d8688c8f919b92b797b96ebbc3957d`, executable_md5 `08e62edab20a002fe1da090b6004fb0d`. It is registered the way other post-2026-11-28 applied migrations are, as a row in `supabase/verification/forward_migration_candidates.tsv` pinned to its git blob. The ledger parity check, the identity staging check and the forward inventory test all pass. This file is where the explanatory comments live; the migration file carries none.
