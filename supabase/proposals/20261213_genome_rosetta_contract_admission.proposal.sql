-- Genome contract admission (engine-agnostic), 2026-12-13. PROPOSAL: apply only after
-- the exact change is reported (Dec 13 work order: "Any live-DB write ... is
-- reported before it is made"). Rollback: 20261213_genome_rosetta_contract_admission.rollback.sql
--
-- Replaces "equal to the pinned generation" with "proved against an accepted
-- contract" for exactly three writes, and only for bills in an OPEN run-scoped
-- Docket admission:
--   * civic_genome_assembly_run insert
--   * civic_genome_trait insert (scoreless: confidence_score must be NULL)
--   * civic_genome_bill_version assembly link (assembly_run_id + 'assembled')
-- Everything else stays quarantined exactly as before (structural representation,
-- source binding, queue execution, bill payload, generation target).
--
-- Proof = an append-only certification receipt (Lighthouse independent recompute)
-- that binds source content hash + ruleset + ruleset sha + output sha and records no
-- hold receipt and no failure receipt, plus an append-only contract binding that
-- names an accepted layer + handoff contract and carries the exact certified output
-- (hash-checked on insert). Each trait must restate one certified unit exactly.
-- The bill's pinned print must still be the current Docket text leaf.
-- Partials and intake holds never assemble.
-- No scores: confidence_score becomes nullable; contract traits must leave it NULL.

-- 1. Certification receipts (verbatim from held 20261123190000, not installed until now)
create table if not exists public.civic_genome_rosetta_certification_receipt (
  receipt_id bigint generated always as identity primary key,
  source_content_id uuid not null,
  source_document_id bigint not null check (source_document_id > 0),
  source_content_hash text not null check (source_content_hash ~ '^[0-9a-f]{64}$'),
  ruleset_version text not null check (length(ruleset_version) > 0),
  ruleset_sha256 text not null check (ruleset_sha256 ~ '^[0-9a-f]{64}$'),
  output_sha256 text not null check (output_sha256 ~ '^[0-9a-f]{64}$'),
  certifier text not null check (certifier = 'lighthouse-independent-recompute-v1'),
  certification_sha256 text not null check (certification_sha256 ~ '^[0-9a-f]{64}$'),
  receipt_json jsonb not null,
  certified_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  unique (source_content_id, output_sha256, certifier)
);
comment on table public.civic_genome_rosetta_certification_receipt is
  'Append-only. Lighthouse recomputation of a Rosetta result against its exact source bytes. Not publication authority by itself.';
create or replace function public.civic_genome_rosetta_certification_receipt_refuse_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'civic_genome_rosetta_certification_receipt is append-only (% refused)', tg_op
    using errcode = 'insufficient_privilege';
end $$;
drop trigger if exists civic_genome_rosetta_certification_receipt_append_only on public.civic_genome_rosetta_certification_receipt;
create trigger civic_genome_rosetta_certification_receipt_append_only
  before update or delete on public.civic_genome_rosetta_certification_receipt
  for each row execute function public.civic_genome_rosetta_certification_receipt_refuse_change();
drop trigger if exists civic_genome_rosetta_certification_receipt_no_truncate on public.civic_genome_rosetta_certification_receipt;
create trigger civic_genome_rosetta_certification_receipt_no_truncate
  before truncate on public.civic_genome_rosetta_certification_receipt
  for each statement execute function public.civic_genome_rosetta_certification_receipt_refuse_change();
alter table public.civic_genome_rosetta_certification_receipt enable row level security;
revoke all on public.civic_genome_rosetta_certification_receipt from anon, authenticated;

-- 2. Accepted contracts (append-only). Seeded with the ACTIVE Rosetta layer contract
--    (rosetta_rule.layer_contract: v1, five layers). A six-layer contract is added by
--    a new row only after Alexander's call; nothing here promotes v2.
create table if not exists public.civic_genome_rosetta_accepted_contract_v1 (
  layer_contract text not null,
  handoff_contract text not null,
  layers text[] not null check (cardinality(layers) > 0 and layers <@ array['H','W','A','O','D','R']),
  accepted_at timestamptz not null default now(),
  note text not null check (length(btrim(note)) > 0),
  primary key (layer_contract, handoff_contract)
);
drop trigger if exists civic_genome_rosetta_accepted_contract_append_only on public.civic_genome_rosetta_accepted_contract_v1;
create trigger civic_genome_rosetta_accepted_contract_append_only
  before update or delete on public.civic_genome_rosetta_accepted_contract_v1
  for each row execute function public.civic_genome_rosetta_certification_receipt_refuse_change();
alter table public.civic_genome_rosetta_accepted_contract_v1 enable row level security;
revoke all on public.civic_genome_rosetta_accepted_contract_v1 from anon, authenticated;
insert into public.civic_genome_rosetta_accepted_contract_v1 (layer_contract, handoff_contract, layers, note)
values ('rosetta-layer-contract-v1', 'civic-genome-rosetta-v12-admission-v1', array['H','W','A','O','D'],
        'Active Rosetta layer contract (5 layers) read through live-detail-v1 + v12 admission. 2026-12-13 Genome gate design fix.')
on conflict do nothing;

-- 3. Contract binding (append-only). Kept apart from the certification receipt, so a
--    receipt the existing reader already stored is used as it is. Carries the exact
--    certified output text; the insert check proves it hashes to the receipt's output
--    sha, so later trait checks read certified evidence, not the writer's word.
create table if not exists public.civic_genome_rosetta_contract_binding_v1 (
  binding_id bigint generated always as identity primary key,
  source_content_id uuid not null,
  output_sha256 text not null check (output_sha256 ~ '^[0-9a-f]{64}$'),
  certifier text not null,
  read_contract text not null check (read_contract = 'rosetta-rule-live-detail-v1'),
  layer_contract text not null,
  handoff_contract text not null,
  output_json_text text not null,
  bound_at timestamptz not null default now(),
  unique (source_content_id, output_sha256, certifier, layer_contract, handoff_contract),
  foreign key (layer_contract, handoff_contract)
    references public.civic_genome_rosetta_accepted_contract_v1 (layer_contract, handoff_contract)
);
create or replace function public.civic_genome_rosetta_contract_binding_check_v1()
returns trigger language plpgsql set search_path = 'pg_catalog', 'public' as $$
begin
  if encode(sha256(convert_to(new.output_json_text, 'UTF8')), 'hex') <> new.output_sha256 then
    raise exception using errcode = '22000', message = 'civic_genome_rosetta_contract_binding_output_hash_mismatch';
  end if;
  if not exists (
    select 1 from public.civic_genome_rosetta_certification_receipt r
     where r.source_content_id = new.source_content_id and r.output_sha256 = new.output_sha256
       and r.certifier = new.certifier
       and (r.receipt_json #>> '{verified_invariants,hold_receipt_absent}') = 'true'
       and (r.receipt_json #>> '{verified_invariants,failure_receipts_absent}') = 'true'
  ) then
    raise exception using errcode = '22000', message = 'civic_genome_rosetta_contract_binding_receipt_missing';
  end if;
  return new;
end $$;
drop trigger if exists civic_genome_rosetta_contract_binding_check on public.civic_genome_rosetta_contract_binding_v1;
create trigger civic_genome_rosetta_contract_binding_check
  before insert on public.civic_genome_rosetta_contract_binding_v1
  for each row execute function public.civic_genome_rosetta_contract_binding_check_v1();
drop trigger if exists civic_genome_rosetta_contract_binding_append_only on public.civic_genome_rosetta_contract_binding_v1;
create trigger civic_genome_rosetta_contract_binding_append_only
  before update or delete on public.civic_genome_rosetta_contract_binding_v1
  for each row execute function public.civic_genome_rosetta_certification_receipt_refuse_change();
alter table public.civic_genome_rosetta_contract_binding_v1 enable row level security;
revoke all on public.civic_genome_rosetta_contract_binding_v1 from anon, authenticated;

-- 4. The proof: returns the binding that proves this exact output for this bill, or
--    NULL. The bill must be in an OPEN run-scoped admission AND its pinned print must
--    still be the current text leaf (same check as the Docket run gate).
create or replace function public.civic_genome_rosetta_contract_binding_for_v1(
  p_genome_bill_id uuid, p_source_document_id bigint, p_source_content_hash text,
  p_ruleset_version text, p_ruleset_sha256 text, p_output_sha256 text)
returns bigint language sql stable security definer set search_path = 'pg_catalog', 'public' as $$
  select b.binding_id
    from public.civic_genome_rosetta_certification_receipt r
    join public.civic_genome_rosetta_contract_binding_v1 b
      on b.source_content_id = r.source_content_id and b.output_sha256 = r.output_sha256
     and b.certifier = r.certifier
   where r.source_document_id = p_source_document_id
     and r.source_content_hash = lower(p_source_content_hash)
     and r.ruleset_version = p_ruleset_version
     and r.ruleset_sha256 = lower(p_ruleset_sha256)
     and r.output_sha256 = lower(p_output_sha256)
     and exists (
       select 1
         from public.civic_genome_bill_version v
         join public.docket_run_scoped_admission a
           on a.source_bill_id = v.source_bill_id and a.source_document_key = v.source_document_key
         join public.docket_bill_observed_text_leaf leaf
           on leaf.source_bill_id = a.source_bill_id and leaf.source_document_key = a.source_document_key
        where v.genome_bill_id = p_genome_bill_id
          and v.rosetta_source_document_id = p_source_document_id
          and a.opened_at is not null and a.closed_at is null)
   order by b.binding_id
   limit 1
$$;
create or replace function public.civic_genome_rosetta_contract_admitted_v1(
  p_genome_bill_id uuid, p_source_document_id bigint, p_source_content_hash text,
  p_ruleset_version text, p_ruleset_sha256 text, p_output_sha256 text)
returns boolean language sql stable security definer set search_path = 'pg_catalog', 'public' as $$
  select public.civic_genome_rosetta_contract_binding_for_v1(p_genome_bill_id, p_source_document_id,
           p_source_content_hash, p_ruleset_version, p_ruleset_sha256, p_output_sha256) is not null
$$;
-- A trait is admitted only if it restates one certified unit exactly: same unit, a
-- layer that unit carries AND the accepted contract names, the exact unit text, its
-- sha256, the proved run's document, and no score.
create or replace function public.civic_genome_rosetta_trait_proved_v1(p_trait public.civic_genome_trait)
returns boolean language plpgsql stable security definer set search_path = 'pg_catalog', 'public' as $$
declare
  v_run public.civic_genome_assembly_run%rowtype;
  v_binding public.civic_genome_rosetta_contract_binding_v1%rowtype;
  v_layers text[];
  v_unit jsonb;
  v_layer text := p_trait.normalized_value_json->>'layer';
  v_ord text := p_trait.normalized_value_json->>'unit_ord';
begin
  if p_trait.confidence_score is not null or v_layer is null or v_ord is null then return false; end if;
  select * into v_run from public.civic_genome_assembly_run ar
   where ar.extraction_run_id = p_trait.extraction_run_id and ar.genome_bill_id = p_trait.genome_bill_id
   order by ar.created_at desc limit 1;
  if not found or p_trait.source_document_id is distinct from v_run.source_document_id then return false; end if;
  select * into v_binding from public.civic_genome_rosetta_contract_binding_v1
   where binding_id = public.civic_genome_rosetta_contract_binding_for_v1(v_run.genome_bill_id, v_run.source_document_id,
           v_run.rosetta_source_content_hash, v_run.rosetta_rule_set_version, v_run.rosetta_rule_manifest_hash,
           v_run.rosetta_output_content_hash);
  if not found then return false; end if;
  select layers into v_layers from public.civic_genome_rosetta_accepted_contract_v1
   where layer_contract = v_binding.layer_contract and handoff_contract = v_binding.handoff_contract;
  if v_layers is null or not (v_layer = any(v_layers)) then return false; end if;
  select u into v_unit from jsonb_array_elements(v_binding.output_json_text::jsonb -> 'units') u
   where u->>'unit_ord' = v_ord limit 1;
  if v_unit is null or not ((v_unit->'layers') ? v_layer) then return false; end if;
  return p_trait.normalized_value_json->>'text' = v_unit->>'raw_text'
     and p_trait.content_hash = encode(sha256(convert_to(v_unit->>'raw_text', 'UTF8')), 'hex')
     and p_trait.source_object_id = v_binding.source_content_id::text || ':' || v_ord
     and p_trait.trait_class = case v_layer when 'H' then 'HELP' when 'W' then 'WORKFLOW'
           when 'A' then 'ACCOUNTABILITY' when 'O' then 'OVERRIDES' when 'D' then 'DEFINITIONS' when 'R' then 'RULES' end;
end $$;
revoke all on function public.civic_genome_rosetta_contract_binding_for_v1(uuid,bigint,text,text,text,text) from public, anon, authenticated;
revoke all on function public.civic_genome_rosetta_contract_admitted_v1(uuid,bigint,text,text,text,text) from public, anon, authenticated;
revoke all on function public.civic_genome_rosetta_trait_proved_v1(public.civic_genome_trait) from public, anon, authenticated;

-- 4b. Scoreless traits
alter table public.civic_genome_trait alter column confidence_score drop not null;

-- 5. Derivative quarantine: same refusal, except the two proved writes
create or replace function public.civic_genome_block_rosetta_derivative_write_v1()
 returns trigger language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
begin
  -- Nested IFs: plpgsql resolves every NEW field named in a condition, and the
  -- two tables have different columns.
  if tg_op = 'INSERT' and tg_table_name = 'civic_genome_assembly_run' then
    if public.civic_genome_rosetta_contract_admitted_v1(new.genome_bill_id, new.source_document_id,
           new.rosetta_source_content_hash, new.rosetta_rule_set_version, new.rosetta_rule_manifest_hash,
           new.rosetta_output_content_hash) then
      return new;
    end if;
  elsif tg_op = 'INSERT' and tg_table_name = 'civic_genome_trait' then
    if public.civic_genome_rosetta_trait_proved_v1(new) then
      return new;
    end if;
  end if;
  raise exception using errcode = '55000', message = 'civic_genome_rosetta_derivative_write_quarantined',
    detail = tg_table_schema || '.' || tg_table_name;
end;
$function$;

-- 6. Assembly target guard: the pin still passes; a proved row passes too
create or replace function public.civic_genome_guard_rosetta_assembly_target_v1()
 returns trigger language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
declare v_target public.civic_genome_rosetta_generation_target%rowtype;
begin
  if nullif(btrim(coalesce(new.rosetta_engine_version,'')),'') is null then
    return new;
  end if;
  if public.civic_genome_rosetta_contract_admitted_v1(new.genome_bill_id, new.source_document_id,
       new.rosetta_source_content_hash, new.rosetta_rule_set_version, new.rosetta_rule_manifest_hash,
       new.rosetta_output_content_hash) then
    return new;
  end if;
  select * into v_target from public.civic_genome_rosetta_generation_target where target_name='current' for share;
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
        'observed_rule_manifest_hash',new.rosetta_rule_manifest_hash,
        'contract_admitted',false
      )::text;
  end if;
  return new;
end;
$function$;

-- 7. Bill-version link: an UPDATE may set assembly_run_id / 'assembled' only to a
--    proved assembly run of the same bill. All other checks unchanged.
create or replace function public.civic_genome_block_bill_version_rosetta_receipt_v1()
 returns trigger language plpgsql set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_key text;
  v_proved boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.assembly_run_id IS NOT NULL
     AND NEW.assembly_run_id IS DISTINCT FROM OLD.assembly_run_id
     AND NEW.rosetta_extraction_run_id IS NOT DISTINCT FROM OLD.rosetta_extraction_run_id THEN
    SELECT public.civic_genome_rosetta_contract_admitted_v1(ar.genome_bill_id, ar.source_document_id,
             ar.rosetta_source_content_hash, ar.rosetta_rule_set_version, ar.rosetta_rule_manifest_hash,
             ar.rosetta_output_content_hash)
      INTO v_proved
      FROM public.civic_genome_assembly_run ar
     WHERE ar.assembly_run_id = NEW.assembly_run_id
       AND ar.genome_bill_id = NEW.genome_bill_id
       AND ar.source_document_id = NEW.rosetta_source_document_id;
    v_proved := coalesce(v_proved, false) AND NEW.processing_state IN ('assembled', OLD.processing_state);
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.rosetta_extraction_run_id IS NOT NULL OR NEW.assembly_run_id IS NOT NULL
      OR NEW.processing_state IN ('assembled','verified','verified_with_findings') THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_rosetta_assembly_write_quarantined';
    END IF;
  ELSIF NOT v_proved THEN
    IF (NEW.rosetta_extraction_run_id IS NOT NULL
        AND NEW.rosetta_extraction_run_id IS DISTINCT FROM OLD.rosetta_extraction_run_id)
      OR (NEW.assembly_run_id IS NOT NULL AND NEW.assembly_run_id IS DISTINCT FROM OLD.assembly_run_id)
      OR (NEW.processing_state IN ('assembled','verified','verified_with_findings')
        AND NEW.processing_state IS DISTINCT FROM OLD.processing_state) THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_rosetta_assembly_write_quarantined';
    END IF;
  END IF;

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
    IF (NEW.receipt_json -> v_key) IS DISTINCT FROM (OLD.receipt_json -> v_key)
       AND NOT (v_proved AND v_key = 'assembly_contract_receipt') THEN
      RAISE EXCEPTION USING ERRCODE='55000',
        MESSAGE='civic_genome_bill_version_derivative_receipt_quarantined',
        DETAIL=v_key;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$function$;
