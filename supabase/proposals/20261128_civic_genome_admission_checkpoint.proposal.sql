-- REVIEW-ONLY PROPOSAL; NOT AN INSTALLED MIGRATION.
-- The existing spine is the only registration writer. No Rosetta execution.
-- Caller must freshly establish live/admitted identity agreement before each
-- invocation. This function independently locks and checks the admitted target.
-- Use a bounded statement_timeout and one transaction per invocation.
create table public.civic_genome_admission_checkpoint_v1 (
  singleton boolean primary key default true check (singleton),
  cursor_bill_id uuid,
  sweep_no bigint not null default 0 check (sweep_no >= 0),
  revision bigint not null default 0 check (revision >= 0),
  sweep_had_progress boolean not null default false,
  sweep_had_failure boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.civic_genome_admission_checkpoint_v1(singleton) values (true);

-- Observations of failures, not a second work queue. The same selector will
-- revisit eligible rows on the next sweep. Never remove a historical receipt.
create table public.civic_genome_admission_failure_receipt_v1 (
  receipt_id bigint generated always as identity primary key,
  sweep_no bigint not null,
  checkpoint_revision bigint not null,
  genome_bill_id uuid not null,
  source_bill_id integer not null,
  sqlstate text not null check (length(sqlstate) = 5),
  observed_at timestamptz not null default now()
);
alter table public.civic_genome_admission_checkpoint_v1 enable row level security;
alter table public.civic_genome_admission_failure_receipt_v1 enable row level security;
revoke all on public.civic_genome_admission_checkpoint_v1, public.civic_genome_admission_failure_receipt_v1 from public, anon, authenticated;
grant select, update on public.civic_genome_admission_checkpoint_v1 to service_role;
grant select, insert on public.civic_genome_admission_failure_receipt_v1 to service_role;
grant usage on sequence public.civic_genome_admission_failure_receipt_v1_receipt_id_seq to service_role;

create function public.civic_genome_admission_window_v1(
  p_rule_set_version text,
  p_rule_manifest_hash text,
  p_promoted_epoch_ms bigint,
  p_batch integer default 5,
  p_scan integer default 500
) returns jsonb
language plpgsql security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_checkpoint public.civic_genome_admission_checkpoint_v1%rowtype;
  v_cursor uuid;
  v_batch integer := greatest(1, least(coalesce(p_batch,5),5));
  v_scan integer := greatest(1, least(coalesce(p_scan,500),500));
  v_window record;
  v_candidate record;
  v_receipt jsonb;
  v_registered integer := 0;
  v_failed integer := 0;
  v_documents bigint := 0;
  v_enqueued bigint := 0;
  v_progress boolean;
  v_had_failure boolean;
  v_idle boolean;
  v_candidate_documents bigint;
  v_candidate_enqueued bigint;
begin
  -- Lock identity first; prevent local target changes during registration.
  perform 1 from public.civic_genome_rosetta_generation_target
    where target_name='current'
      and rule_set_version=p_rule_set_version
      and lower(rule_manifest_hash)=lower(p_rule_manifest_hash)
      and floor(extract(epoch from promoted_at)*1000)::bigint=p_promoted_epoch_ms
    for share;
  if not found then
    return jsonb_build_object('status','target_mismatch');
  end if;
  select * into v_checkpoint from public.civic_genome_admission_checkpoint_v1
    where singleton for update skip locked;
  if not found then
    return jsonb_build_object('status','checkpoint_unavailable');
  end if;
  v_cursor := v_checkpoint.cursor_bill_id;
  -- Exact candidate from merged PR #916, with local parameter substitution.
  select * into strict v_window from (
with bill_window as materialized (
  select genome_bill_id, structural_dna_json
  from public.civic_genome_bill
  where genome_bill_id >= coalesce(v_cursor::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    and genome_bill_id is distinct from v_cursor::uuid
  order by genome_bill_id
  limit greatest(1, least(coalesce(v_scan::int, 500), 500))
), eligible as materialized (
  select bill.genome_bill_id,
         (bill.structural_dna_json ->> 'source_bill_id')::int as source_bill_id
    from bill_window bill
    join lateral (
      select cache.bill as detail
        from public.docket_bill_detail_cache cache
       where cache.bill_id = (bill.structural_dna_json ->> 'source_bill_id')::int
       order by cache.fetched_at desc
       limit 1
    ) latest on true
   where bill.structural_dna_json ->> 'source_bill_id' ~ '^[0-9]+$'
     and (
       exists (
         select 1
           from jsonb_array_elements(coalesce(latest.detail -> 'texts', '[]'::jsonb)) doc
          where nullif(doc ->> 'doc_id', '') is not null
            and coalesce(nullif(doc ->> 'state_link', ''), nullif(doc ->> 'url', '')) is not null
       )
       or exists (
         select 1
           from jsonb_array_elements(coalesce(latest.detail -> 'amendments', '[]'::jsonb)) doc
          where nullif(doc ->> 'amendment_id', '') is not null
            and coalesce(nullif(doc ->> 'state_link', ''), nullif(doc ->> 'url', '')) is not null
       )
     )
     and not exists (
       select 1
         from public.civic_genome_legislative_version_queue queue
         join public.civic_genome_bill_version version
           on version.bill_version_id = queue.bill_version_id
        where version.genome_bill_id = bill.genome_bill_id
     )
     and not exists (
       select 1
         from public.docket_bill_detail_derived_work_v1 work
        where work.source_bill_id = case
          when coalesce(bill.structural_dna_json ->> 'source_bill_id','') ~ '^[0-9]+$'
            then (bill.structural_dna_json ->> 'source_bill_id')::int
          else null
        end
          and work.work_state in ('eligible','leased','degraded')
     )
   order by bill.genome_bill_id
   limit greatest(1, least(coalesce(v_batch::int, 20), 100))
), summary as (
  select (select count(*)::int from bill_window) as window_count,
         (select count(*)::int from eligible) as candidate_count,
         (select genome_bill_id from bill_window order by genome_bill_id desc limit 1) as window_end,
         (select genome_bill_id from eligible order by genome_bill_id desc limit 1) as last_candidate
)
select window_count, candidate_count,
       coalesce((select jsonb_agg(to_jsonb(eligible) order by genome_bill_id) from eligible), '[]'::jsonb) as candidates,
       case
         when candidate_count >= greatest(1, least(coalesce(v_batch::int, 20), 100)) then last_candidate
         when window_count < greatest(1, least(coalesce(v_scan::int, 500), 500)) then null
         else window_end
       end as next_cursor,
       candidate_count < greatest(1, least(coalesce(v_batch::int, 20), 100))
         and window_count < greatest(1, least(coalesce(v_scan::int, 500), 500)) as sweep_complete
from summary
  ) selected_window;
  for v_candidate in
    select * from jsonb_to_recordset(v_window.candidates)
      as candidate(genome_bill_id uuid,source_bill_id integer)
    order by genome_bill_id
  loop
    begin
      v_receipt := public.register_docket_legislative_version_spine(v_candidate.source_bill_id,true);
      if v_receipt is null or jsonb_typeof(v_receipt) <> 'object' then
        raise exception using errcode='P0001',message='invalid_registration_receipt';
      end if;
      v_candidate_documents := coalesce((v_receipt->>'registered_document_count')::bigint,0);
      v_candidate_enqueued := coalesce((v_receipt->>'queued_or_refreshed_count')::bigint,0);
      if v_candidate_documents < 0 or v_candidate_enqueued < 0 then
        raise exception using errcode='P0001',message='invalid_registration_counts';
      end if;
      v_documents := v_documents + v_candidate_documents;
      v_enqueued := v_enqueued + v_candidate_enqueued;
      v_registered := v_registered + 1;
    exception when others then
      -- PostgreSQL subtransaction rolls back this candidate's writes only.
      -- Statement cancellation / assertion failure are not caught by OTHERS.
      insert into public.civic_genome_admission_failure_receipt_v1
        (sweep_no,checkpoint_revision,genome_bill_id,source_bill_id,sqlstate)
      values (v_checkpoint.sweep_no,v_checkpoint.revision,v_candidate.genome_bill_id,v_candidate.source_bill_id,SQLSTATE);
      v_failed := v_failed + 1;
    end;
  end loop;
  v_progress := v_checkpoint.sweep_had_progress or v_enqueued>0;
  v_had_failure := v_checkpoint.sweep_had_failure or v_failed>0;
  v_idle := v_window.sweep_complete and not v_progress and not v_had_failure;
  -- Cursor, registration writes and failure receipts commit atomically.
  update public.civic_genome_admission_checkpoint_v1
    set cursor_bill_id=v_window.next_cursor,
        sweep_no=sweep_no+case when v_window.sweep_complete then 1 else 0 end,
        revision=revision+1,
        sweep_had_progress=case when v_window.sweep_complete then false else v_progress end,
        sweep_had_failure=case when v_window.sweep_complete then false else v_had_failure end,
        updated_at=now()
    where singleton;
  return jsonb_build_object(
    'status','processed','revision',v_checkpoint.revision+1,
    'window_count',v_window.window_count,'selected',v_window.candidate_count,
    'registered_bills',v_registered,'registered_documents',v_documents,
    'enqueued',v_enqueued,'failed',v_failed,'next_cursor',v_window.next_cursor,
    'sweep_complete',v_window.sweep_complete,'idle_sweep',v_idle,
    'sweep_had_failure',v_had_failure);
end;
$function$;
revoke all on function public.civic_genome_admission_window_v1(text,text,bigint,integer,integer) from public,anon,authenticated;
grant execute on function public.civic_genome_admission_window_v1(text,text,bigint,integer,integer) to service_role;
