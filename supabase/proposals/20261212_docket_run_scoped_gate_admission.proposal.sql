-- =============================================================================
-- 20261212_docket_run_scoped_gate_admission.proposal.sql
-- PROPOSAL. NOT APPLIED. Covered by Alexander's go on the 100-bill run
-- (2026-12-12 14:54 UTC); applied only when the Rosetta lane says the draw is
-- checked and sealed. Builds on top of 20261212175253_docket_shared_text_leaf_layer.
--
-- Rosetta lane's choice: open the gate to exactly the run's 100 bills, each
-- pinned to the print it drew, and leave every other bill's behavior unchanged.
--
-- What this adds:
--   1. public.docket_run_scoped_admission: one row per (run, bill), with the
--      pinned source_document_key. Rows are inert until sealed_at and opened_at
--      are set; closed_at closes them again. Nothing is deleted to close a run.
--   2. docket_current_authoritative_source_v1 keeps its cache path unchanged
--      and gains a run path: an open, sealed admission row is admitted only
--      while the bill's current text leaf (docket_bill_observed_text_leaf) is
--      still the pinned print. Same columns, same contract.
--   3. public.docket_run_scoped_admission_drift: every admission row whose
--      pinned print is no longer the bill's current leaf (or has no leaf).
--
-- With no open admission rows the gate returns exactly what it returns now.
-- Undo: 20261212_docket_run_scoped_gate_admission.rollback.sql.
-- =============================================================================

create table public.docket_run_scoped_admission (
  admission_id uuid not null default gen_random_uuid() unique,
  run_id text not null check (run_id ~ '^[a-z0-9][a-z0-9._-]{2,80}$'),
  source_bill_id integer not null,
  source_document_key text not null,
  list_sha256 text not null check (list_sha256 ~ '^[0-9a-f]{64}$'),
  loaded_at timestamptz not null default now(),
  sealed_at timestamptz,
  opened_at timestamptz,
  closed_at timestamptz,
  primary key (run_id, source_bill_id),
  check (source_document_key <> ''),
  check (opened_at is null or sealed_at is not null),
  check (opened_at is null or opened_at >= sealed_at)
  -- closed_at may be set at any stage, so a run can be stopped before it opens.
);

-- At most one open admission per bill across all runs, so the gate never
-- carries two authority rows for one bill (the pipeline requires exactly one).
create unique index docket_run_scoped_admission_one_open_per_bill
  on public.docket_run_scoped_admission (source_bill_id)
  where opened_at is not null and closed_at is null;

comment on table public.docket_run_scoped_admission is
  'Run-scoped Docket gate admission (e.g. the 100-bill end-to-end run). A row admits its bill to docket_current_authoritative_source_v1 only while sealed, opened, not closed, and only while the pinned print is still the bill''s current text leaf.';

alter table public.docket_run_scoped_admission enable row level security;
revoke all on public.docket_run_scoped_admission from public;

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
),
run_leaf as (
  -- Run-scoped admission: only rows Alexander's run has sealed and opened, and
  -- only while the bill's current text leaf is still the pinned print. If the
  -- leaf moved, the bill is not admitted (see docket_run_scoped_admission_drift).
  select
    admission.admission_id as activation_id,
    leaf.detail_state as state,
    leaf.detail_session_id as session_id,
    -- No cache window exists for a run row. The observation the run drew from
    -- is the Docket detail fetch, so it stands in for cache_fetched_at; this
    -- keeps the pipeline check docket_detail_fetched_at >= cache_fetched_at true.
    leaf.docket_detail_fetched_at as cache_fetched_at,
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
  from public.docket_run_scoped_admission admission
  join public.docket_bill_observed_text_leaf leaf
    on leaf.source_bill_id = admission.source_bill_id
   and leaf.source_document_key = admission.source_document_key
  where admission.opened_at is not null
    and admission.closed_at is null
    -- One authority row per bill: the cache path wins if it ever names the bill.
    and not exists (
      select 1 from lineage_leaf cached where cached.source_bill_id = admission.source_bill_id
    )
),
admitted as (
  select * from lineage_leaf
  union all
  select * from run_leaf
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
from admitted leaf;

create view public.docket_run_scoped_admission_drift
with (security_invoker = true)
as
select
  admission.run_id,
  admission.source_bill_id,
  admission.source_document_key as pinned_source_document_key,
  current_leaf.source_document_key as current_source_document_key,
  current_leaf.docket_detail_fetched_at as current_as_of,
  case when current_leaf.source_document_key is null then 'no_current_leaf'
       else 'current_leaf_moved' end as drift
from public.docket_run_scoped_admission admission
left join lateral (
  select leaf.source_document_key, leaf.docket_detail_fetched_at
  from public.docket_bill_observed_text_leaf leaf
  where leaf.source_bill_id = admission.source_bill_id
  order by leaf.stage_rank desc nulls last, leaf.provider_sequence desc nulls last, leaf.source_document_key desc
  limit 1
) current_leaf on true
where admission.closed_at is null
  and current_leaf.source_document_key is distinct from admission.source_document_key;

revoke all on public.docket_run_scoped_admission_drift from public;
do $$
declare
  object_name text;
begin
  foreach object_name in array array['docket_run_scoped_admission', 'docket_run_scoped_admission_drift'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on public.%I from anon', object_name);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', object_name);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select on public.%I to service_role', object_name);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant insert, update on public.docket_run_scoped_admission to service_role';
  end if;
end
$$;
