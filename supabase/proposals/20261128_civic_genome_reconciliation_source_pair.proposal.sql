-- REVIEW-ONLY PROPOSAL, NOT AN INSTALLED MIGRATION.
-- Index supports the existing Docket authority and current-result reconciliation
-- joins on source_bill_id + source_document_key, without changing eligibility,
-- identities, lineage, authority freshness, or the registration writer.
-- Build in an approved nontransactional session only. Verify index validity,
-- compare actual plans and resource use, and retain existing indexes.
create index concurrently if not exists civic_genome_bill_version_source_pair_lookup_v1
  on public.civic_genome_bill_version (source_bill_id, source_document_key);
