-- Lighthouse amendment attachment polling. Standalone concurrent build; do not run inside a transaction.
-- Inspect existing/invalid indexes and follow the production migration ledger before rollout.
-- Keep time, retry cap, hash validity and final eligibility in the original selector.
CREATE INDEX CONCURRENTLY idx_genome_version_amendment_attachment_candidates
ON public.civic_genome_bill_version (updated_at, bill_version_id)
WHERE document_family = 'amendment'
  AND processing_state = 'source_ingested'
  AND rosetta_source_document_id IS NOT NULL
  AND (
    (NOT (receipt_json ? 'amendment_attachment_evaluation_v1')
      AND (base_bill_version_id IS NULL OR NOT (receipt_json ? 'amendment_attachment_v1')))
    OR receipt_json->'amendment_attachment_evaluation_v1'->>'status' IN ('evaluating', 'evaluation_failed')
  );
-- Bounded rollback (standalone): DROP INDEX CONCURRENTLY public.idx_genome_version_amendment_attachment_candidates;
