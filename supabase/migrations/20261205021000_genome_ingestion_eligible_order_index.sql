-- Owner directive 2026-12-04: the ingestion worker must not sort every eligible
-- queue row on each claim. Measured before this index: the claim sorted all
-- eligible due rows (planner: Sort over ~43k rows) to take 5.
-- This partial index lets the claim walk eligible rows oldest-first and stop as
-- soon as it has its batch, and lets the run cursor resume right after the last
-- row it took. Additive only; no rows change.
-- Undo: drop index if exists public.idx_legislative_version_queue_eligible_order;
create index if not exists idx_legislative_version_queue_eligible_order
  on public.civic_genome_legislative_version_queue (created_at, queue_id)
  where queue_state = 'eligible';
