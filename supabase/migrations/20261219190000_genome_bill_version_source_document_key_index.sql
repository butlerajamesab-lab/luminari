-- Version queue claim: index civic_genome_bill_version by source_document_key.
--
-- Measured live 2026-12-19 (EXPLAIN ANALYZE of the claim's candidate scan):
-- the planner starts from docket_current_authoritative_source_v1 (1,583 rows
-- once bill detail refreshed) and joins civic_genome_bill_version on
-- source_document_key. The only index containing that column leads with
-- genome_bill_id, so each lookup walked the whole index: 11-22 ms per row,
-- 37 s per claim, above the worker's 15 s limit, so no job was claimed.
--
-- Undo: drop index concurrently if exists
--   public.idx_civic_genome_bill_version_source_document_key;
create index concurrently if not exists idx_civic_genome_bill_version_source_document_key
  on public.civic_genome_bill_version (source_document_key);
