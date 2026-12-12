-- =============================================================================
-- 20261212175253_docket_shared_text_leaf_layer.sql
-- APPLIED to Lighthouse (wepxlinwbjrkqdzkqpar) on 2026-12-12 at 17:52 UTC on
-- Alexander's yes, after the live row-for-row gate comparison was rerun
-- (0 differences, 3,291 = 3,291). Recorded production version 20261212175253.
--
-- Rule this follows (Alexander, 2026-12-12): build on top of what exists, never
-- beside it.
--
-- docket_current_authoritative_source_v1 already holds the logic "newest text
-- version observed at each bill's latest Docket detail fetch" (its eligible and
-- lineage_leaf steps). It also reads docket_bill_state_cache (frozen
-- 2026-11-20) through a 24-hour filter, so it returns 0 rows today.
--
-- This proposal:
--   1. MOVES that existing logic, unchanged, into one shared layer:
--      public.docket_bill_observed_text_leaf.
--   2. Redefines docket_current_authoritative_source_v1 ON TOP of that layer.
--      Same columns, same order, same cache/activation/queue conditions, so it
--      returns the same rows (see the row-for-row comparison in
--      supabase/verification/docket_authority_gate_row_comparison_20261212.sql).
--      It is still the gate the Rosetta enqueue trigger and pipeline read, and
--      it stays closed while the Civic Genome is unplugged from Rosetta.
--   3. Adds the cache-free reader ON TOP of the same layer:
--      public.docket_current_source_genome_v1 = the layer + the current-session
--      rule. No cache, no clock; as_of per row.
--   4. Adds one partial index the layer's version lookup needs.
--
-- One copy of the lineage logic, two readers on top of it.
-- Undo: supabase/verification/20261212175253_docket_shared_text_leaf_layer_ROLLBACK.sql restores the exact
-- prior definition of docket_current_authoritative_source_v1 and drops the rest.
-- =============================================================================

create index if not exists idx_civic_genome_bill_version_source_text
  on public.civic_genome_bill_version (source_bill_id, source_document_key)
  where document_family = 'text';

-- 1. The shared layer: the former eligible + lineage_leaf joins of
--    docket_current_authoritative_source_v1, minus its cache/activation/queue
--    conditions, which stay in that view.
create view public.docket_bill_observed_text_leaf
with (security_invoker = true)
as
select
  detail.bill_id as source_bill_id,
  detail.fetched_at as docket_detail_fetched_at,
  upper(coalesce(detail.bill ->> 'state', '')) as detail_state,
  case when coalesce(detail.bill ->> 'session_id', '') ~ '^[0-9]+$'
       then (detail.bill ->> 'session_id')::integer end as detail_session_id,
  document.source_document_key,
  document.provider_document_id,
  document.document_family,
  document.provider_document_type,
  document.normalized_version_type,
  document.provider_sequence,
  document.stage_rank,
  document.source_url,
  document.provider_url,
  document.provider_hash,
  document.provider_size,
  document.provider_date,
  document.latest_observed_at,
  version.bill_version_id,
  version.genome_bill_id,
  version.predecessor_bill_version_id
from public.docket_bill_detail_cache detail
join public.docket_bill_source_document document
  on document.source_bill_id = detail.bill_id
 and document.document_family = 'text'
 and document.latest_observed_at = detail.fetched_at
join public.civic_genome_bill_version version
  on version.source_bill_id = document.source_bill_id
 and version.source_document_key = document.source_document_key
 and version.document_family = 'text'
where not exists (
  select 1
  from public.civic_genome_bill_version successor
  where successor.predecessor_bill_version_id = version.bill_version_id
    and successor.genome_bill_id = version.genome_bill_id
    and successor.document_family = 'text'
);

comment on view public.docket_bill_observed_text_leaf is
  'Shared layer: newest text version (genome lineage leaf) observed at each bill''s latest Docket detail fetch. Read by docket_current_authoritative_source_v1 (the Rosetta gate) and docket_current_source_genome_v1. No cache, no clock.';

revoke all on public.docket_bill_observed_text_leaf from public;

-- 2. The gate, on top of the layer. Columns, cache window, activation and queue
--    conditions are exactly as in 20261002061000_docket_quota_safe_current_window.sql.
create or replace view public.docket_current_authoritative_source_v1
with (security_invoker = true)
as
with current_top_bill_ids as materialized (
  select distinct
    cache.state,
    cache.session_id,
    cache.fetched_at,
    (current_bill.value ->> 'bill_id')::integer as source_bill_id
  from public.docket_bill_state_cache cache
  cross join lateral jsonb_array_elements(cache.bills)
    with ordinality as current_bill(value, ordinality)
  where cache.fetched_at >= now() - interval '24 hours'
    and extract(year from cache.fetched_at at time zone 'UTC')
        = extract(year from current_timestamp at time zone 'UTC')
    and current_bill.ordinality <= 100
    and coalesce(current_bill.value ->> 'bill_id', '') ~ '^[0-9]+$'
),
current_activation as materialized (
  select
    activation.activation_id,
    activation.state,
    activation.session_id,
    activation.cache_fetched_at,
    binding.queue_id,
    binding.source_bill_id
  from current_top_bill_ids current_bill
  join public.docket_jurisdiction_activation_run activation
    on activation.state = current_bill.state
   and activation.session_id = current_bill.session_id
   and activation.cache_fetched_at = current_bill.fetched_at
  join public.docket_jurisdiction_activation_bill binding
    on binding.activation_id = activation.activation_id
   and binding.state = activation.state
   and binding.session_id = activation.session_id
   and binding.source_bill_id = current_bill.source_bill_id
  join public.docket_bill_processing_queue queue
    on queue.queue_id = binding.queue_id
   and queue.source_bill_id = binding.source_bill_id
   and queue.queue_state = 'completed'
),
lineage_leaf as materialized (
  select
    current.activation_id,
    current.state,
    current.session_id,
    current.cache_fetched_at,
    leaf.docket_detail_fetched_at,
    leaf.source_bill_id,
    leaf.source_document_key,
    leaf.provider_document_id,
    leaf.document_family,
    leaf.provider_document_type,
    leaf.normalized_version_type,
    leaf.provider_sequence,
    leaf.stage_rank,
    leaf.source_url,
    leaf.provider_url,
    leaf.provider_hash,
    leaf.provider_size,
    leaf.provider_date,
    leaf.latest_observed_at,
    leaf.bill_version_id,
    leaf.genome_bill_id
  from current_activation current
  join public.docket_bill_processing_queue queue
    on queue.queue_id = current.queue_id
   and queue.source_bill_id = current.source_bill_id
   and queue.queue_state = 'completed'
  join public.docket_bill_observed_text_leaf leaf
    on leaf.source_bill_id = current.source_bill_id
   and leaf.docket_detail_fetched_at >= queue.created_at
)
select
  'lighthouse-docket-operational-authority-v1'::text as contract,
  leaf.activation_id,
  leaf.state,
  leaf.session_id,
  leaf.cache_fetched_at,
  leaf.docket_detail_fetched_at,
  leaf.source_bill_id,
  leaf.source_document_key,
  leaf.provider_document_id,
  leaf.document_family,
  leaf.provider_document_type,
  leaf.normalized_version_type,
  leaf.provider_sequence,
  leaf.stage_rank,
  leaf.source_url,
  leaf.provider_url,
  leaf.provider_hash,
  leaf.provider_size,
  leaf.provider_date,
  leaf.latest_observed_at,
  leaf.bill_version_id,
  leaf.genome_bill_id,
  encode(
    extensions.digest(
      convert_to(
        jsonb_build_object(
          'contract', 'lighthouse-docket-operational-authority-v1',
          'activation_id', leaf.activation_id,
          'state', leaf.state,
          'session_id', leaf.session_id,
          'cache_fetched_at', leaf.cache_fetched_at,
          'docket_detail_fetched_at', leaf.docket_detail_fetched_at,
          'source_bill_id', leaf.source_bill_id,
          'source_document_key', leaf.source_document_key,
          'provider_document_id', leaf.provider_document_id,
          'provider_hash', leaf.provider_hash,
          'provider_date', leaf.provider_date
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  ) as authority_sha256
from lineage_leaf leaf;

-- 3. The cache-free reader, on top of the same layer.
create view public.docket_current_source_genome_v1
with (security_invoker = true)
as
with sessions as (
  select distinct on (state, session_id)
    state,
    session_id,
    coalesce(nullif(session ->> 'year_end', '')::integer,
             nullif(session ->> 'year_start', '')::integer, 0) as sort_year,
    coalesce(session ->> 'prior', '') in ('1', 'true') as prior_true,
    coalesce(session ->> 'sine_die', '') in ('1', 'true') as sine_die_true,
    coalesce(session ->> 'prior', '') in ('0', 'false') as prior_false,
    coalesce(session ->> 'sine_die', '') in ('0', 'false') as sine_die_false
  from (
    select upper(coalesce(d.bill ->> 'state', '')) as state,
           (d.bill ->> 'session_id')::integer as session_id,
           d.bill -> 'session' as session,
           d.fetched_at
    from public.docket_bill_detail_cache d
    where coalesce(d.bill ->> 'session_id', '') ~ '^[0-9]+$'
      and coalesce(d.bill ->> 'state', '') <> ''
  ) detail_sessions
  order by state, session_id, fetched_at desc
),
current_session as (
  -- SQL twin of pick_preferred_legiscan_session (server/docket-session.ts):
  -- newest by year among sessions the provider marks current; else the newest
  -- not marked prior; else the newest. Ties go to the higher session_id.
  select distinct on (state) state, session_id
  from sessions
  order by state,
           (not prior_true and not sine_die_true and (prior_false or sine_die_false)) desc,
           (not prior_true) desc,
           sort_year desc,
           session_id desc
)
select
  'lighthouse-docket-current-source-genome-v1'::text as contract,
  leaf.detail_state as state,
  leaf.detail_session_id as session_id,
  leaf.docket_detail_fetched_at as as_of,
  leaf.source_bill_id,
  leaf.source_document_key,
  leaf.provider_document_id,
  leaf.document_family,
  leaf.provider_document_type,
  leaf.normalized_version_type,
  leaf.provider_sequence,
  leaf.stage_rank,
  leaf.source_url,
  leaf.provider_url,
  leaf.provider_hash,
  leaf.provider_size,
  leaf.provider_date,
  leaf.latest_observed_at,
  leaf.bill_version_id,
  leaf.genome_bill_id,
  encode(sha256(convert_to(jsonb_build_object(
    'contract', 'lighthouse-docket-current-source-genome-v1',
    'state', leaf.detail_state,
    'session_id', leaf.detail_session_id,
    'as_of', leaf.docket_detail_fetched_at,
    'source_bill_id', leaf.source_bill_id,
    'source_document_key', leaf.source_document_key,
    'provider_document_id', leaf.provider_document_id,
    'provider_hash', leaf.provider_hash,
    'provider_date', leaf.provider_date)::text, 'UTF8')), 'hex') as source_sha256
from public.docket_bill_observed_text_leaf leaf
join current_session cs
  on cs.state = leaf.detail_state
 and cs.session_id = leaf.detail_session_id;

comment on view public.docket_current_source_genome_v1 is
  'Current text version of each bill in each jurisdiction''s current session, on top of docket_bill_observed_text_leaf. No cache, no clock; as_of shows when the Docket last observed the bill. Not read by the Rosetta gate.';

revoke all on public.docket_current_source_genome_v1 from public;
do $$
declare
  view_name text;
begin
  foreach view_name in array array['docket_bill_observed_text_leaf', 'docket_current_source_genome_v1'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on public.%I from anon', view_name);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', view_name);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select on public.%I to service_role', view_name);
    end if;
  end loop;
end
$$;
