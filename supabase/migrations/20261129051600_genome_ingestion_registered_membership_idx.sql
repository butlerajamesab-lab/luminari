-- Narrow membership scan for ingestion; preserve the canonical version state.
-- Standalone concurrent DDL. No source or queue row changes.
CREATE INDEX CONCURRENTLY idx_genome_ingestion_registered_membership
ON public.civic_genome_bill_version (bill_version_id)
WHERE processing_state = 'registered';
