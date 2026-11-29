-- Verify the forward migration was installed by replay; then reproduce the
-- original baseline within an isolated transaction and exercise the actual
-- pinned migration and its fail-closed guard. Roll back to installed state.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $installed$
BEGIN
  IF (SELECT reloptions FROM pg_class WHERE oid='public.civic_genome_bill_version'::regclass)
     IS DISTINCT FROM ARRAY['autovacuum_vacuum_scale_factor=0.1']::text[]
  THEN RAISE EXCEPTION 'Forward migration did not install expected storage parameter'; END IF;
END
$installed$;
ALTER TABLE public.civic_genome_bill_version RESET (autovacuum_vacuum_scale_factor);
CREATE TEMP TABLE maintenance_baseline AS
SELECT oid,reloptions,relacl,relowner,relrowsecurity,relforcerowsecurity,relfilenode
FROM pg_class WHERE oid IN (
  'public.civic_genome_bill_version'::regclass,
  'public.civic_genome_legislative_version_queue'::regclass
);
\ir ../migrations/20261129172648_genome_version_autovacuum_scale_factor.sql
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

-- Execute the exact same migration again against the changed catalog.
-- Only the expected guard exception is acceptable; restore the savepoint
-- before further assertions so the outer disposable transaction survives.
SAVEPOINT maintenance_reapply;
\set ON_ERROR_STOP off
\ir ../migrations/20261129172648_genome_version_autovacuum_scale_factor.sql
\set reapply_sqlstate :SQLSTATE
\set reapply_message :LAST_ERROR_MESSAGE
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT maintenance_reapply;
RELEASE SAVEPOINT maintenance_reapply;
SELECT (:'reapply_sqlstate' = 'P0001'
    AND :'reapply_message' = 'Maintenance baseline drift; inspect before applying') AS expected_guard_rejection
\gset
\if :expected_guard_rejection
  \echo Exact migration reapplication rejected by baseline guard
\else
  DO $unexpected$ BEGIN RAISE EXCEPTION 'Expected exact baseline guard rejection on reapplication'; END $unexpected$;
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
