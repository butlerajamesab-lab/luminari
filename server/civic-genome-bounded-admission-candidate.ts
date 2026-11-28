/**
 * Candidate only: no runtime import or activation.
 * $1 = candidate cap (1..100), $2 = previous UUID or null, $3 = scan cap (1..500).
 * An empty candidate list is NOT sweep completion. A full candidate batch
 * advances only to its last returned candidate, not the end of its window.
 * Persist the returned cursor only after resolving the selected registrations;
 * this query itself is read-only and grants no admission authority.
 */
export const SELECT_BOUNDED_ADMISSION_WINDOW_SQL = `with bill_window as materialized (
  select genome_bill_id, structural_dna_json
  from public.civic_genome_bill
  where genome_bill_id >= coalesce($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    and genome_bill_id is distinct from $2::uuid
  order by genome_bill_id
  limit greatest(1, least(coalesce($3::int, 500), 500))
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
   limit greatest(1, least(coalesce($1::int, 20), 100))
), summary as (
  select (select count(*)::int from bill_window) as window_count,
         (select count(*)::int from eligible) as candidate_count,
         (select genome_bill_id from bill_window order by genome_bill_id desc limit 1) as window_end,
         (select genome_bill_id from eligible order by genome_bill_id desc limit 1) as last_candidate
)
select window_count, candidate_count,
       coalesce((select jsonb_agg(to_jsonb(eligible) order by genome_bill_id) from eligible), '[]'::jsonb) as candidates,
       case
         when candidate_count >= greatest(1, least(coalesce($1::int, 20), 100)) then last_candidate
         when window_count < greatest(1, least(coalesce($3::int, 500), 500)) then null
         else window_end
       end as next_cursor,
       candidate_count < greatest(1, least(coalesce($1::int, 20), 100))
         and window_count < greatest(1, least(coalesce($3::int, 500), 500)) as sweep_complete
from summary`;
