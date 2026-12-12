-- Undo for 20261212_docket_current_source_genome_v1.proposal.sql.
-- Removes only what the proposal created. No data is touched.
drop view if exists public.docket_current_source_genome_v1;
drop index if exists public.idx_civic_genome_bill_version_source_text;
