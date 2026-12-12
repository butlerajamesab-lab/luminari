-- =============================================================================
-- 20261212_docket_current_source_genome_v1.proposal.sql
-- PROPOSAL. NOT APPLIED. Needs Alexander's yes before it goes near Lighthouse
-- (wepxlinwbjrkqdzkqpar).
--
-- Why: docket_current_authoritative_source_v1 reads docket_bill_state_cache
-- (frozen 2026-11-20, warmer retired on purpose) through a 24-hour freshness
-- filter, so it returns 0 rows by construction.
--
-- What this does: adds a SUCCESSOR view that names the current text of every
-- bill in each jurisdiction's current session from the Docket detail records
-- and the Civic Genome, with no cache and no wall clock. Each row carries its
-- as_of date (when the Docket last observed that bill), so a freeze is visible
-- instead of silently emptying the view.
--
-- What this does NOT do: it does not touch docket_current_authoritative_source_v1.
-- That view is the gate the trigger enqueue_docket_current_authoritative_version_v1
-- and the legislative version pipeline use to admit versions toward Rosetta.
-- Leaving it alone keeps the Civic Genome unplugged from Rosetta, as decided.
-- Swapping the gate onto this view is a separate, later step, taken together
-- with the Rosetta lane when extraction is ready.
--
-- Undo: 20261212_docket_current_source_genome_v1.rollback.sql (drops the view
-- and the index; nothing else is created or changed).
-- =============================================================================

-- The version lookup below joins on (source_bill_id, source_document_key).
-- civic_genome_bill_version has no index leading on source_bill_id today.
create index if not exists idx_civic_genome_bill_version_source_text
  on public.civic_genome_bill_version (source_bill_id, source_document_key)
  where document_family = 'text';

create view public.docket_current_source_genome_v1
with (security_invoker = true)
as
with detail as (
  select d.bill_id as source_bill_id,
         d.fetched_at as docket_detail_fetched_at,
         upper(coalesce(d.bill->>'state', '')) as state,
         (d.bill->>'session_id')::integer as session_id,
         d.bill->'session' as session
    from public.docket_bill_detail_cache d
   where coalesce(d.bill->>'session_id', '') ~ '^[0-9]+$'
     and coalesce(d.bill->>'state', '') <> ''
), sessions as (
  select distinct on (state, session_id)
         state,
         session_id,
         coalesce(nullif(session->>'year_end', '')::integer,
                  nullif(session->>'year_start', '')::integer, 0) as sort_year,
         coalesce(session->>'prior', '') in ('1', 'true') as prior_true,
         coalesce(session->>'sine_die', '') in ('1', 'true') as sine_die_true,
         coalesce(session->>'prior', '') in ('0', 'false') as prior_false,
         coalesce(session->>'sine_die', '') in ('0', 'false') as sine_die_false
    from detail
   order by state, session_id, docket_detail_fetched_at desc
), current_session as (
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
), eligible as (
  select detail.state,
         detail.session_id,
         detail.docket_detail_fetched_at,
         document.source_bill_id,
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
         version.genome_bill_id
    from detail
    join current_session cs
      on cs.state = detail.state
     and cs.session_id = detail.session_id
    join public.docket_bill_source_document document
      on document.source_bill_id = detail.source_bill_id
     and document.document_family = 'text'
     and document.latest_observed_at = detail.docket_detail_fetched_at
    join public.civic_genome_bill_version version
      on version.source_bill_id = document.source_bill_id
     and version.source_document_key = document.source_document_key
     and version.document_family = 'text'
)
select 'lighthouse-docket-current-source-genome-v1'::text as contract,
       leaf.state,
       leaf.session_id,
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
         'state', leaf.state,
         'session_id', leaf.session_id,
         'as_of', leaf.docket_detail_fetched_at,
         'source_bill_id', leaf.source_bill_id,
         'source_document_key', leaf.source_document_key,
         'provider_document_id', leaf.provider_document_id,
         'provider_hash', leaf.provider_hash,
         'provider_date', leaf.provider_date)::text, 'UTF8')), 'hex') as source_sha256
  from eligible leaf
 where not exists (
   select 1
     from public.civic_genome_bill_version successor
    where successor.predecessor_bill_version_id = leaf.bill_version_id
      and successor.genome_bill_id = leaf.genome_bill_id
      and successor.document_family = 'text'
 );

comment on view public.docket_current_source_genome_v1 is
  'Current text version of each bill in each jurisdiction''s current session, from Docket detail records and the Civic Genome. No cache, no clock; as_of shows when the Docket last observed the bill. Not read by the Rosetta enqueue gate (docket_current_authoritative_source_v1).';

revoke all on public.docket_current_source_genome_v1 from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.docket_current_source_genome_v1 from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.docket_current_source_genome_v1 from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on public.docket_current_source_genome_v1 to service_role';
  end if;
end
$$;
