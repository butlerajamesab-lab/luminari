-- Undo for 20261213_genome_rosetta_contract_admission.proposal.sql.
-- Restores the three trigger functions to their exact live bodies of 2026-12-13
-- (read with pg_get_functiondef before the change) and drops the proof function.
-- KEPT on purpose (append-only records and legitimate results are never deleted):
--   civic_genome_rosetta_certification_receipt, civic_genome_rosetta_accepted_contract_v1,
--   civic_genome_rosetta_contract_binding_v1 (and its insert check),
--   any assembly run / trait written under the contract, and confidence_score
--   stays nullable (re-adding NOT NULL would require deleting scoreless traits).
begin;
CREATE OR REPLACE FUNCTION public.civic_genome_block_rosetta_derivative_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = 'civic_genome_rosetta_derivative_write_quarantined',
    DETAIL = TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME;
END;
$function$;

CREATE OR REPLACE FUNCTION public.civic_genome_guard_rosetta_assembly_target_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_target public.civic_genome_rosetta_generation_target%rowtype;
begin
  if nullif(btrim(coalesce(new.rosetta_engine_version,'')),'') is null then
    return new;
  end if;

  select * into v_target
  from public.civic_genome_rosetta_generation_target
  where target_name='current'
  for share;
  if not found then
    raise exception using errcode='55000',message='civic_genome_rosetta_generation_target_unavailable';
  end if;

  if new.rosetta_engine_version is distinct from v_target.engine_version
     or new.rosetta_rule_set_version is distinct from v_target.rule_set_version
     or new.rosetta_rule_manifest_hash is distinct from v_target.rule_manifest_hash then
    raise exception using
      errcode='22000',
      message='civic_genome_rosetta_assembly_target_mismatch',
      detail=jsonb_build_object(
        'target_engine_version',v_target.engine_version,
        'target_rule_set_version',v_target.rule_set_version,
        'target_rule_manifest_hash',v_target.rule_manifest_hash,
        'target_validation_test_name',v_target.validation_test_name,
        'target_promoted_at',v_target.promoted_at,
        'observed_engine_version',new.rosetta_engine_version,
        'observed_rule_set_version',new.rosetta_rule_set_version,
        'observed_rule_manifest_hash',new.rosetta_rule_manifest_hash
      )::text;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.civic_genome_block_bill_version_rosetta_receipt_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_key text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.rosetta_extraction_run_id IS NOT NULL OR NEW.assembly_run_id IS NOT NULL
      OR NEW.processing_state IN ('assembled','verified','verified_with_findings') THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_rosetta_assembly_write_quarantined';
    END IF;
  ELSE
    IF (NEW.rosetta_extraction_run_id IS NOT NULL
        AND NEW.rosetta_extraction_run_id IS DISTINCT FROM OLD.rosetta_extraction_run_id)
      OR (NEW.assembly_run_id IS NOT NULL AND NEW.assembly_run_id IS DISTINCT FROM OLD.assembly_run_id)
      OR (NEW.processing_state IN ('assembled','verified','verified_with_findings')
        AND NEW.processing_state IS DISTINCT FROM OLD.processing_state) THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_rosetta_assembly_write_quarantined';
    END IF;
  END IF;

  -- Preserve provider_document_id, source_content_hash, source_byte_hash,
  -- docket_authority_* and other raw evidence fields. Reject newly introduced
  -- or modified derivative receipts; allow their removal during cleanup.
  FOR v_key IN
    SELECT key
      FROM jsonb_object_keys(COALESCE(NEW.receipt_json,'{}'::jsonb)) AS receipt_keys(key)
     WHERE key ~ '^(rosetta_|assembly_|prism_)'
        OR key IN ('current_rosetta_status','family_resolution_status')
  LOOP
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_derivative_receipt_quarantined',
        DETAIL=v_key;
    END IF;
    IF (NEW.receipt_json -> v_key) IS DISTINCT FROM (OLD.receipt_json -> v_key) THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_derivative_receipt_quarantined',
        DETAIL=v_key;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$function$;

drop function if exists public.civic_genome_rosetta_trait_proved_v1(public.civic_genome_trait);
drop function if exists public.civic_genome_rosetta_contract_admitted_v1(uuid,bigint,text,text,text,text);
drop function if exists public.civic_genome_rosetta_contract_binding_for_v1(uuid,bigint,text,text,text,text);
commit;
