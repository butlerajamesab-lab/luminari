-- Disposable proposal only; no active migration or production execution.
-- Record physical membership once per successful scan, rather than changing
-- all manifest rows merely to refresh a timestamp. All artifact changes remain
-- in the authoritative manifest. Preserve receipt membership and time together.
-- Store an identical membership only once. The observation ledger is append-only
-- and contains a timestamp and hash, not a fresh copy of every artifact key.
CREATE TABLE public.luminari_corpus_manifest_membership_v1 (
  membership_hash text PRIMARY KEY CHECK (membership_hash ~ '^[0-9a-f]{64}$'),
  physical_artifact_keys text[] NOT NULL,
  CHECK (array_position(physical_artifact_keys, NULL) IS NULL),
  CHECK (membership_hash = encode(sha256(convert_to(to_jsonb(physical_artifact_keys)::text,'UTF8')),'hex'))
);
CREATE TABLE public.luminari_corpus_manifest_observation_v1 (
  observation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  observed_at timestamptz NOT NULL,
  membership_hash text NOT NULL REFERENCES public.luminari_corpus_manifest_membership_v1(membership_hash)
);
ALTER TABLE public.luminari_corpus_manifest_membership_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.luminari_corpus_manifest_observation_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.luminari_corpus_manifest_membership_v1 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.luminari_corpus_manifest_observation_v1 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.luminari_corpus_manifest_membership_v1,public.luminari_corpus_manifest_observation_v1 TO service_role;
CREATE POLICY manifest_membership_service_read ON public.luminari_corpus_manifest_membership_v1
  FOR SELECT TO service_role USING (true);
CREATE POLICY manifest_observation_service_read ON public.luminari_corpus_manifest_observation_v1
  FOR SELECT TO service_role USING (true);
CREATE INDEX manifest_membership_keys_idx ON public.luminari_corpus_manifest_membership_v1
  USING gin (physical_artifact_keys);
CREATE INDEX manifest_observation_membership_time_idx ON public.luminari_corpus_manifest_observation_v1
  (membership_hash, observed_at DESC);

CREATE FUNCTION public.luminari_corpus_effective_observed_at_v1(p_artifact_key text,p_row_observed_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $observed$
  SELECT greatest(p_row_observed_at, (
    SELECT max(latest.observed_at)
    FROM public.luminari_corpus_manifest_membership_v1 m
    CROSS JOIN LATERAL (
      SELECT o.observed_at FROM public.luminari_corpus_manifest_observation_v1 o
      WHERE o.membership_hash=m.membership_hash
      ORDER BY o.observed_at DESC LIMIT 1
    ) latest
    WHERE m.physical_artifact_keys @> ARRAY[p_artifact_key]
  ));
$observed$;
REVOKE ALL ON FUNCTION public.luminari_corpus_effective_observed_at_v1(text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.luminari_corpus_effective_observed_at_v1(text,timestamptz) TO service_role;

DO $install$
DECLARE
  fn oid := 'public.sync_luminari_corpus_source_manifest_v2()'::regprocedure;
  original_acl aclitem[];
  original_owner oid;
  original_config text[];
BEGIN
  SELECT proacl,proowner,proconfig INTO original_acl,original_owner,original_config FROM pg_proc WHERE oid=fn;
  IF md5(pg_get_functiondef(fn)) <> '0957f39fd538cc287fe90632a0d1e3d3'
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid=fn)
     OR has_function_privilege('anon',fn,'EXECUTE')
     OR has_function_privilege('authenticated',fn,'EXECUTE')
     OR NOT has_function_privilege('service_role',fn,'EXECUTE') THEN
    RAISE EXCEPTION 'Corpus manifest source or access boundary drift';
  END IF;
  EXECUTE $candidate$
CREATE OR REPLACE FUNCTION public.sync_luminari_corpus_source_manifest_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'storage', 'pg_temp'
AS $function$
declare
  v_storage_objects integer:=0;
  v_new_or_changed integer:=0;
  v_missing integer:=0;
  v_active_manifest integer:=0;
  v_pending integer:=0;
  v_membership_keys text[];
  v_membership_hash text;
begin
  select count(*)::int
  into v_storage_objects
  from storage.objects o
  where o.bucket_id in ('State Enriched Registry bucket','Everything backbone related','Batch');

  select count(*)::int
  into v_new_or_changed
  from storage.objects o
  left join public.luminari_corpus_source_artifact_v1 a
    on a.artifact_key=o.bucket_id||'/'||o.name
  where o.bucket_id in ('State Enriched Registry bucket','Everything backbone related','Batch')
    and (
      a.artifact_key is null
      or a.storage_state<>'active'
      or a.transport_etag is distinct from o.metadata->>'eTag'
      or a.byte_size is distinct from coalesce((o.metadata->>'size')::bigint,0)
      or a.mimetype is distinct from o.metadata->>'mimetype'
      or a.storage_updated_at is distinct from o.updated_at
    );

  with observed_objects as materialized (
    select o.* from storage.objects o
    where o.bucket_id in ('State Enriched Registry bucket','Everything backbone related','Batch')
  ), upserted as (
  insert into public.luminari_corpus_source_artifact_v1 as current_artifact (
    artifact_key,bucket_id,object_name,transport_etag,byte_size,mimetype,artifact_role,
    jurisdiction_hint,semantic_family,generation_label,storage_created_at,storage_updated_at,
    observed_at,metadata,storage_state,storage_missing_observed_at
  )
  select incoming.*
  from (
  select
    o.bucket_id||'/'||o.name,
    o.bucket_id,
    o.name,
    o.metadata->>'eTag',
    coalesce((o.metadata->>'size')::bigint,0),
    o.metadata->>'mimetype',
    case
      when o.bucket_id='Batch' then 'batch_source_observation'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%ENRICHED-PASS%' then 'state_enrichment_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%RESOURCE-DIRECTORY%' then 'state_resource_directory_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ~* 'registry[-_ (]' then 'state_registry_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%DEEP-DIVE%' then 'domain_deep_dive_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%ADDENDUM%' then 'addendum_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%CLAIM-CATALOG%' then 'claim_catalog_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%GAP-PLAYBOOK%' then 'gap_playbook_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%BENEFITS-CASCADE%' then 'benefits_cascade_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%SOL-COLLISION%' then 'sol_collision_source'
      when o.bucket_id='State Enriched Registry bucket' and o.name ilike '%FEDERAL-%' then 'federal_reference_source'
      when o.bucket_id='Everything backbone related' and o.name ilike '%.xlsx' then 'structured_workbook_source'
      when o.bucket_id='Everything backbone related' and coalesce(o.metadata->>'mimetype','')='application/json' then 'structured_backbone_source'
      when o.bucket_id='Everything backbone related' and coalesce(o.metadata->>'mimetype','') in ('text/csv','binary/octet-stream') and o.name ~* '(jsonl|csv|legislator)' then 'structured_backbone_source'
      when o.bucket_id='Everything backbone related' and o.name ilike '%.sql' then 'derivative_sql_artifact'
      when o.bucket_id='Everything backbone related' and o.name ilike '%.zip' then 'derivative_bundle_artifact'
      else 'unclassified_source'
    end,
    state_match.state_code,
    lower(regexp_replace(
      regexp_replace(o.name,'\.(docx|xlsx|json|jsonl|csv|sql|zip|md|pdf)$','','i'),
      '[-_ ]?(enriched[-_ ]?pass[0-9]*|resource[-_ ]?directory|2026|\([0-9]+\)|[0-9]+)$','','i'
    )),
    case
      when o.name ~* 'ENRICHED-PASS([0-9]+)' then substring(o.name from '(?i)ENRICHED-PASS([0-9]+)')
      when o.name ~* 'RESOURCE-DIRECTORY' then 'resource_directory'
      when o.name ~* 'DEEP-DIVE' then 'deep_dive'
      when o.name ~* 'ADDENDUM' then 'addendum'
      else null
    end,
    o.created_at,
    o.updated_at,
    now(),
    jsonb_build_object(
      'storage_metadata',o.metadata,
      'manifest_version','fresh_corpus_continuous_manifest_v2',
      'storage_state','active'
    ),
    'active',
    null::timestamptz
  from observed_objects o
  left join lateral (
    select s.state_code
    from (values
      ('alabama','AL'),('alaska','AK'),('arizona','AZ'),('arkansas','AR'),('california','CA'),
      ('colorado','CO'),('connecticut','CT'),('delaware','DE'),('florida','FL'),('georgia','GA'),
      ('hawaii','HI'),('idaho','ID'),('illinois','IL'),('indiana','IN'),('iowa','IA'),
      ('kansas','KS'),('kentucky','KY'),('louisiana','LA'),('maine','ME'),('maryland','MD'),
      ('massachusetts','MA'),('michigan','MI'),('minnesota','MN'),('mississippi','MS'),('missouri','MO'),
      ('montana','MT'),('nebraska','NE'),('nevada','NV'),('new-hampshire','NH'),('new-jersey','NJ'),
      ('new-mexico','NM'),('newmexico','NM'),('new-york','NY'),('north-carolina','NC'),('northcarolina','NC'),
      ('north-dakota','ND'),('northdakota','ND'),('ohio','OH'),('oklahoma','OK'),('oregon','OR'),
      ('pennsylvania','PA'),('rhode-island','RI'),('south-carolina','SC'),('southcarolina','SC'),
      ('south-dakota','SD'),('southdakota','SD'),('tennessee','TN'),('texas','TX'),('utah','UT'),
      ('vermont','VT'),('west-virginia','WV'),('westvirginia','WV'),('virginia','VA'),
      ('washington-dc','DC'),('washington','WA'),('wisconsin','WI'),('wyoming','WY'),
      ('puerto-rico','PR'),('guam','GU'),('american-samoa','AS'),('northern-mariana','MP'),
      ('cnmi','MP'),('virgin-islands','VI')
    ) as s(name_slug,state_code)
    where regexp_replace(lower(o.name),'[^a-z0-9]+','-','g')
      ~ ('(^|-)'||s.name_slug||'(-|$)')
    order by length(s.name_slug) desc
    limit 1
  ) state_match on true
  where o.bucket_id in ('State Enriched Registry bucket','Everything backbone related','Batch')
  ) as incoming (
    artifact_key,bucket_id,object_name,transport_etag,byte_size,mimetype,artifact_role,
    jurisdiction_hint,semantic_family,generation_label,storage_created_at,storage_updated_at,
    observed_at,metadata,storage_state,storage_missing_observed_at
  )
  -- Do not submit unchanged rows to ON CONFLICT at all. Its WHERE guard
  -- is still required for races against another writer.
  where not exists (
    select 1 from public.luminari_corpus_source_artifact_v1 existing
    where existing.artifact_key=incoming.artifact_key
      and not (existing.transport_etag is distinct from incoming.transport_etag
     or existing.byte_size is distinct from incoming.byte_size
     or existing.mimetype is distinct from incoming.mimetype
     or existing.artifact_role is distinct from incoming.artifact_role
     or existing.jurisdiction_hint is distinct from incoming.jurisdiction_hint
     or existing.semantic_family is distinct from incoming.semantic_family
     or existing.generation_label is distinct from incoming.generation_label
     or existing.storage_created_at is distinct from incoming.storage_created_at
     or existing.storage_updated_at is distinct from incoming.storage_updated_at
     or existing.metadata is distinct from ((existing.metadata-'storage_missing_observed_at'-'storage_resolution')||incoming.metadata)
     or existing.storage_state is distinct from 'active'
     or existing.storage_missing_observed_at is not null)
  )
  on conflict(artifact_key) do update set
    transport_etag=excluded.transport_etag,
    byte_size=excluded.byte_size,
    mimetype=excluded.mimetype,
    artifact_role=excluded.artifact_role,
    jurisdiction_hint=excluded.jurisdiction_hint,
    semantic_family=excluded.semantic_family,
    generation_label=excluded.generation_label,
    storage_created_at=excluded.storage_created_at,
    storage_updated_at=excluded.storage_updated_at,
    content_sha256=case
      when current_artifact.transport_etag is distinct from excluded.transport_etag
        or current_artifact.byte_size is distinct from excluded.byte_size
        or current_artifact.storage_updated_at is distinct from excluded.storage_updated_at
      then null else current_artifact.content_sha256 end,
    extracted_text_sha256=case
      when current_artifact.transport_etag is distinct from excluded.transport_etag
        or current_artifact.byte_size is distinct from excluded.byte_size
        or current_artifact.storage_updated_at is distinct from excluded.storage_updated_at
      then null else current_artifact.extracted_text_sha256 end,
    extraction_status=case
      when current_artifact.transport_etag is distinct from excluded.transport_etag
        or current_artifact.byte_size is distinct from excluded.byte_size
        or current_artifact.storage_updated_at is distinct from excluded.storage_updated_at
      then 'pending' else current_artifact.extraction_status end,
    observed_at=now(),
    metadata=(current_artifact.metadata-'storage_missing_observed_at'-'storage_resolution')||excluded.metadata,
    storage_state='active',
    storage_missing_observed_at=null
  where current_artifact.transport_etag is distinct from excluded.transport_etag
     or current_artifact.byte_size is distinct from excluded.byte_size
     or current_artifact.mimetype is distinct from excluded.mimetype
     or current_artifact.artifact_role is distinct from excluded.artifact_role
     or current_artifact.jurisdiction_hint is distinct from excluded.jurisdiction_hint
     or current_artifact.semantic_family is distinct from excluded.semantic_family
     or current_artifact.generation_label is distinct from excluded.generation_label
     or current_artifact.storage_created_at is distinct from excluded.storage_created_at
     or current_artifact.storage_updated_at is distinct from excluded.storage_updated_at
     or current_artifact.metadata is distinct from ((current_artifact.metadata-'storage_missing_observed_at'-'storage_resolution')||excluded.metadata)
     or current_artifact.storage_state is distinct from 'active'
     or current_artifact.storage_missing_observed_at is not null
  returning artifact_key
  )
  select coalesce(array_agg(o.bucket_id||'/'||o.name order by o.bucket_id,o.name),ARRAY[]::text[])
  into v_membership_keys from observed_objects o;

  v_membership_hash:=encode(sha256(convert_to(to_jsonb(v_membership_keys)::text,'UTF8')),'hex');
  insert into public.luminari_corpus_manifest_membership_v1(membership_hash,physical_artifact_keys)
    values(v_membership_hash,v_membership_keys) on conflict(membership_hash) do nothing;
  -- A collision or mismatched stored membership must never yield a receipt.
  if not exists (
    select 1 from public.luminari_corpus_manifest_membership_v1 m
    where m.membership_hash=v_membership_hash and m.physical_artifact_keys=v_membership_keys
  ) then raise exception 'Corpus observation membership identity mismatch'; end if;
  insert into public.luminari_corpus_manifest_observation_v1(observed_at,membership_hash)
    values(now(),v_membership_hash);

  with missing as (
    update public.luminari_corpus_source_artifact_v1 a
    set storage_state='missing',
        storage_missing_observed_at=coalesce(a.storage_missing_observed_at,now()),
        observed_at=now(),
        metadata=(a.metadata-'storage_resolution')||jsonb_build_object(
          'storage_state','missing',
          'storage_missing_observed_at',coalesce(a.storage_missing_observed_at,now())
        )
    where a.storage_state='active'
      and a.bucket_id in ('State Enriched Registry bucket','Everything backbone related','Batch')
      and case when not exists (
        select 1 from storage.objects o
        where o.bucket_id=a.bucket_id and o.name=a.object_name
      ) then not exists (
        select 1 from public.resolve_luminari_corpus_storage_artifact_v1(a.artifact_key)
      ) else false end
    returning 1
  )
  select count(*)::int into v_missing from missing;

  -- Logical availability survives removal of redundant physical copies. The
  -- original path, timestamps, hashes and every provenance FK remain intact.
  update public.luminari_corpus_source_artifact_v1 a
  set storage_state='active',storage_missing_observed_at=null,
      metadata=(a.metadata-'storage_missing_observed_at')||jsonb_build_object(
        'storage_state','active','storage_resolution','retained_exact_copy')
  where a.bucket_id in ('State Enriched Registry bucket','Everything backbone related','Batch')
    and case when not exists (select 1 from storage.objects o
      where o.bucket_id=a.bucket_id and o.name=a.object_name)
    then exists (select 1 from public.resolve_luminari_corpus_storage_artifact_v1(a.artifact_key))
    else false end
    and (a.storage_state<>'active' or a.metadata->>'storage_resolution' is distinct from 'retained_exact_copy');

  with ranked as (
    select artifact_key,
      first_value(artifact_key) over(partition by content_sha256,byte_size order by physical_present desc,artifact_key) canonical_artifact,
      row_number() over(partition by content_sha256,byte_size order by physical_present desc,artifact_key) duplicate_rank
    from (
      select a.*,exists(select 1 from storage.objects o
        where o.bucket_id=a.bucket_id and o.name=a.object_name) physical_present
      from public.luminari_corpus_source_artifact_v1 a
      where storage_state='active' and content_sha256 is not null
    ) available
  ), desired as (
    select a.artifact_key,
           case when r.duplicate_rank>1 then r.canonical_artifact else null end as duplicate_of
    from public.luminari_corpus_source_artifact_v1 a
    left join ranked r on r.artifact_key=a.artifact_key
    where a.storage_state='active'
  )
  update public.luminari_corpus_source_artifact_v1 a
  set exact_duplicate_of=d.duplicate_of
  from desired d
  where a.artifact_key=d.artifact_key
    and a.storage_state='active'
    and a.exact_duplicate_of is distinct from d.duplicate_of;

  select count(*)::int,
         count(*) filter(where extraction_status='pending')::int
  into v_active_manifest,v_pending
  from public.luminari_corpus_source_artifact_v1
  where storage_state='active';

  return jsonb_build_object(
    'contract','fresh_corpus_continuous_manifest_v2',
    'storage_objects',v_storage_objects,
    'active_manifest_artifacts',v_active_manifest,
    'new_or_changed_artifacts',v_new_or_changed,
    'newly_missing_artifacts',v_missing,
    'pending_extraction_artifacts',v_pending,
    'source_objects_deleted',0,
    'synced_at',clock_timestamp()
  );
end;
$function$;
$candidate$;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=fn AND prosecdef
      AND proacl IS NOT DISTINCT FROM original_acl
      AND proowner=original_owner AND proconfig IS NOT DISTINCT FROM original_config)
     OR has_function_privilege('anon',fn,'EXECUTE')
     OR has_function_privilege('authenticated',fn,'EXECUTE')
     OR NOT has_function_privilege('service_role',fn,'EXECUTE') THEN
    RAISE EXCEPTION 'Corpus manifest access or identity changed';
  END IF;
END
$install$;
