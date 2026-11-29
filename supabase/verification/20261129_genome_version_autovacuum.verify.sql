-- Fresh disposable replay only; test catalog changes and reversible scope.
-- Global baseline is an explicit fixture condition, not a production SET.
BEGIN;
SET LOCAL lock_timeout='2s';
CREATE TEMP TABLE maintenance_baseline AS
SELECT oid,reloptions,relacl,relowner,relrowsecurity,relforcerowsecurity,relfilenode
FROM pg_class WHERE oid IN (
  'public.civic_genome_bill_version'::regclass,
  'public.civic_genome_legislative_version_queue'::regclass
);
\ir ../proposals/20261129_genome_version_autovacuum.proposal.sql
DO $verify$
BEGIN
  IF (SELECT reloptions FROM pg_class WHERE oid='public.civic_genome_bill_version'::regclass)
     IS DISTINCT FROM ARRAY['autovacuum_vacuum_scale_factor=0.1']::text[]
  THEN RAISE EXCEPTION 'Unexpected storage parameters'; END IF;
  IF EXISTS (
    SELECT 1 FROM maintenance_baseline b JOIN pg_class c USING(oid)
    WHERE c.relacl IS DISTINCT FROM b.relacl OR c.relowner<>b.relowner
       OR c.relrowsecurity<>b.relrowsecurity OR c.relforcerowsecurity<>b.relforcerowsecurity
       OR c.relfilenode<>b.relfilenode
       OR (c.oid='public.civic_genome_legislative_version_queue'::regclass AND c.reloptions IS DISTINCT FROM b.reloptions)
  ) THEN RAISE EXCEPTION 'Unexpected ownership, access, heap rewrite or queue setting change'; END IF;
  IF current_setting('autovacuum_vacuum_scale_factor')::numeric<>0.2
     OR current_setting('autovacuum_vacuum_threshold')::integer<>50
  THEN RAISE EXCEPTION 'Global setting changed'; END IF;
END
$verify$;

-- Execute the exact same proposal again against the changed catalog.
-- Only the expected guard exception is acceptable; restore the savepoint
-- before further assertions so the outer disposable transaction survives.
SAVEPOINT maintenance_reapply;
\set ON_ERROR_STOP off
\ir ../proposals/20261129_genome_version_autovacuum.proposal.sql
\set reapply_sqlstate :SQLSTATE
\set reapply_message :LAST_ERROR_MESSAGE
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT maintenance_reapply;
RELEASE SAVEPOINT maintenance_reapply;
SELECT (:'reapply_sqlstate' = 'P0001'
    AND :'reapply_message' = 'Maintenance baseline drift; inspect before applying') AS expected_guard_rejection
\gset
\if :expected_guard_rejection
  \echo Exact proposal reapplication rejected by baseline guard
\else
  DO $ BEGIN RAISE EXCEPTION 'Expected exact baseline guard rejection on reapplication'; END $;
\endif
DO $post_guard$
BEGIN
  IF (SELECT reloptions FROM pg_class WHERE oid='public.civic_genome_bill_version'::regclass)
     IS DISTINCT FROM ARRAY['autovacuum_vacuum_scale_factor=0.1']::text[]
  THEN RAISE EXCEPTION 'Rejected reapplication did not preserve the initial change'; END IF;
END
$post_guard$;
ALTER TABLE public.civic_genome_bill_version RESET (autovacuum_vacuum_scale_factor);
DO $rollback_check$
BEGIN
  IF EXISTS (SELECT 1 FROM maintenance_baseline b JOIN pg_class c USING(oid)
             WHERE c.reloptions IS DISTINCT FROM b.reloptions)
  THEN RAISE EXCEPTION 'Rollback mismatch'; END IF;
END
$rollback_check$;
ROLLBACK;
