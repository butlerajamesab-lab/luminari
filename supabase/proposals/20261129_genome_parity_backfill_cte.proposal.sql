-- Forward-only candidate. Live original definition MD5 a16de14b13b3042bb15136f9174a18ed.
-- No production execution authorized by this proposal. Existing ACL retained by CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION public.civic_genome_version_queue_parity_backfill_v1(p_batch_size integer DEFAULT 25, p_monthly_cap integer DEFAULT 10000, p_headroom integer DEFAULT 500)
 RETURNS TABLE(batch_id uuid, enqueued_eligible integer, enqueued_held integer, month_used integer, remaining_unqueued bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_batch uuid := gen_random_uuid();
  v_used integer;
  v_headroom_ok boolean;
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 25 then
    raise exception 'parity_backfill_batch_out_of_range';
  end if;
  if p_monthly_cap is null or p_monthly_cap < 1 or p_monthly_cap > 10000
     or p_headroom is null or p_headroom < 0 or p_headroom >= p_monthly_cap then
    raise exception 'parity_backfill_budget_args_invalid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('civic-genome-version-queue-policy', 0));

  select count(*)::integer into v_used
    from public.legiscan_api_request_ledger l
   where l.month_start = date_trunc('month', current_timestamp at time zone 'UTC')::date;
  v_headroom_ok := v_used < (p_monthly_cap - p_headroom);

  with parity_pick(bill_version_id, cls, priority, queue_state) as materialized (
  select c.bill_version_id, c.cls, c.priority,
         case when c.cls = 'current' and v_headroom_ok then 'eligible' else 'held' end
    from (
      select v.bill_version_id, v.genome_bill_id, v.stage_rank, v.provider_sequence,
             (v.stage_rank * 1000) + v.provider_sequence as priority,
             public.docket_bill_deliberation_class_v1(v.source_bill_id) as cls
        from public.civic_genome_bill_version v
       where v.document_family = 'text'
         and v.processing_state = 'registered'
         and not exists (select 1 from public.civic_genome_legislative_version_queue q
                          where q.bill_version_id = v.bill_version_id)
    ) c
   order by (c.cls = 'current') desc, c.genome_bill_id, c.stage_rank, c.provider_sequence
   limit p_batch_size
  ), ins as (
    insert into public.civic_genome_legislative_version_queue
      (bill_version_id, queue_state, priority, attempt_count, next_attempt_at,
       last_failure_class, last_error_code)
    select p.bill_version_id, p.queue_state, p.priority, 0,
           case when p.queue_state = 'eligible' then now() else 'infinity'::timestamptz end,
           case when p.queue_state = 'eligible' then null
                when p.cls = 'current' then 'provider_budget_headroom_hold'
                else 'provider_budget_policy_hold' end,
           case when p.queue_state = 'eligible' then null
                when p.cls = 'current' then 'monthly_headroom_below_' || p_headroom::text
                else 'paid_provider_fallback_not_eligible_v1:' || p.cls end
      from parity_pick p
    on conflict (bill_version_id) do nothing
    returning queue_id, bill_version_id, queue_state
  )
  insert into public.civic_genome_version_queue_policy_receipt_v1
    (batch_id, action, bill_version_id, queue_id, new_queue_state, deliberation_class)
  select v_batch, 'backfill_enqueued', i.bill_version_id, i.queue_id, i.queue_state, p.cls
    from ins i join parity_pick p on p.bill_version_id = i.bill_version_id;

  return query
  select v_batch,
         (select count(*)::integer from public.civic_genome_version_queue_policy_receipt_v1 r
           where r.batch_id = v_batch and r.new_queue_state = 'eligible'),
         (select count(*)::integer from public.civic_genome_version_queue_policy_receipt_v1 r
           where r.batch_id = v_batch and r.new_queue_state = 'held'),
         v_used,
         (select count(*) from public.civic_genome_bill_version v
           where v.document_family = 'text' and v.processing_state = 'registered'
             and not exists (select 1 from public.civic_genome_legislative_version_queue q
                              where q.bill_version_id = v.bill_version_id));
end
$function$;
