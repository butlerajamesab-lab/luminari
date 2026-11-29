-- Forward-only migration promoted from reviewed proposal #934.
-- CLI-generated identity 20261129172648; fail closed on baseline drift.
-- One table, inherited cost throttling and all other maintenance settings intact.
DO $maintenance$
DECLARE
  relation_oid oid := 'public.civic_genome_bill_version'::regclass;
BEGIN
  -- Bound lock acquisition and serialize catalog verification with table DDL.
  PERFORM set_config('lock_timeout', '2s', true);
  LOCK TABLE public.civic_genome_bill_version IN SHARE UPDATE EXCLUSIVE MODE;
  IF current_setting('autovacuum') <> 'on'
     OR current_setting('autovacuum_vacuum_scale_factor')::numeric <> 0.2
     OR current_setting('autovacuum_vacuum_threshold')::integer <> 50
     OR (SELECT reloptions IS NOT NULL FROM pg_class WHERE oid=relation_oid)
     OR NOT EXISTS (
       SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
       WHERE i.indrelid=relation_oid AND i.indisvalid AND i.indisready
         AND c.relname='idx_genome_ingestion_registered_membership'
     )
  THEN RAISE EXCEPTION 'Maintenance baseline drift; inspect before applying'; END IF;
  EXECUTE 'ALTER TABLE public.civic_genome_bill_version SET (autovacuum_vacuum_scale_factor=0.1)';
END
$maintenance$;
