-- Only eligible non-null leases can be stranded. No queue or version row changes.
CREATE INDEX CONCURRENTLY idx_genome_ingestion_eligible_lease
ON public.civic_genome_legislative_version_queue (locked_at, queue_id)
WHERE queue_state = 'eligible' AND locked_at IS NOT NULL;
