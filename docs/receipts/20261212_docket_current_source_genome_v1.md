# Docket current source from the genome: proposal receipt (2026-12-12)

Why: `docket_current_authoritative_source_v1` reads `docket_bill_state_cache` (52 rows, newest 2026-11-20 09:05 UTC, warmer retired) through a 24-hour freshness filter, so it returns 0 rows. Reported by Luminar's reconciliation report (2026-12-12, Lighthouse step 1). Confirmed read-only on live.

What the proposal adds: a successor view, `docket_current_source_genome_v1`, plus one partial index. It names the current text version of each bill in each jurisdiction's current session from `docket_bill_detail_cache`, `docket_bill_source_document` and `civic_genome_bill_version`. No cache and no clock. Each row carries `as_of`, the date the Docket last saw that bill, so the Nov freeze shows up in the data instead of emptying the view.

What it leaves alone, and why: `docket_current_authoritative_source_v1` is the gate that trigger `enqueue_docket_current_authoritative_version_v1` (on `civic_genome_bill_version`) and `server/civic-genome-legislative-version-pipeline.ts` use to admit versions toward Rosetta. The Civic Genome is unplugged from Rosetta on purpose until extraction is right. If the gate filled up, that feed would open again, so it is not touched. Moving the gate onto this view is a later step, decided together with the Rosetta lane.

Live read-only evidence (SELECT only, hash joins forced because the index does not exist yet):
- 160,403 rows = 160,403 bills (one row per bill), 52 jurisdictions, one session each.
- Washington: 3,411 rows from 3,413 detail records in session 2166.
- as_of runs from 2026-08-06 to 2026-11-24.
- Reference check: for all 52 jurisdictions, the session the view picks matches the session in the frozen cache (52 same, 0 differ). The SQL session rule mirrors `pick_preferred_legiscan_session`.

Test: `server/docket-current-source-genome-proposal.test.ts` (PGlite). Checks that the view never reads the cache or the clock, leaves the gate and trigger alone, and returns the newest text leaf per current-session bill. It also checks that rows still come back when the cache is empty, that hashes are deterministic, and that the rollback removes exactly the view and the index.

Not yet known: query speed on live once the index exists. Check with EXPLAIN right after applying.

Apply: needs Alexander's yes. Undo: `supabase/proposals/20261212_docket_current_source_genome_v1.rollback.sql`.
