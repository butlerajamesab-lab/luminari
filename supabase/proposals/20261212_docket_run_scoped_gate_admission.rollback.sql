-- Undo for 20261212_docket_run_scoped_gate_admission.proposal.sql.
-- 1. Restores docket_current_authoritative_source_v1 exactly as set by
--    supabase/migrations/20261212175253_docket_shared_text_leaf_layer.sql.
-- 2. Drops the drift view and the admission table. The admission rows are a
--    run record; export them first if they must be kept:
--    select * from public.docket_run_scoped_admission order by run_id, source_bill_id;
-- BEGIN RESTORE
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
-- END RESTORE
drop view if exists public.docket_run_scoped_admission_drift;
drop table if exists public.docket_run_scoped_admission;
