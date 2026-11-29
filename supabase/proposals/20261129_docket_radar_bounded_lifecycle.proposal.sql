with requested(source_bill_id) as (
       select unnest($1::integer[])
     )
     select requested.source_bill_id,
            velocity.velocity_score, velocity.events_14d, velocity.amended_7d,
            next_event.next_event_date, next_event.next_event_class,
            next_event.next_event_description,
            null::text as trait_class,
            null::bigint as base_count, null::bigint as latest_count,
            null::bigint as delta,
            false as base_has_trait_coverage, false as latest_has_trait_coverage
       from requested
       left join (with requested_genomes as materialized (
  select distinct genome_bill_id from public.civic_genome_lifecycle_event_v2
  where source_bill_id = any($1::integer[])
), current_revision as materialized (
  select g.genome_bill_id, r.source_event_keys
  from requested_genomes g
  cross join lateral (
    select source_event_keys from public.civic_genome_lifecycle_source_revision_v3
    where genome_bill_id=g.genome_bill_id
    order by observed_at desc, created_at desc, source_revision_id desc
    limit 1
  ) r
)
select event.state_code,event.source_bill_id,
 count(*) filter (where event.observed_at > now()-interval '14 days') as events_14d,
 count(*) filter (where event.event_type='amended' and event.observed_at > now()-interval '7 days') as amended_7d,
 round(coalesce(sum((greatest(event.importance,0)+1)::numeric * exp((-extract(epoch from now()-event.observed_at))/86400.0/7.0)) filter (where event.observed_at > now()-interval '14 days'),0::numeric),4)
   + 2.0 * count(*) filter (where event.event_type='amended' and event.observed_at > now()-interval '7 days') as velocity_score
from current_revision revision
cross join lateral unnest(revision.source_event_keys) source_key(source_key)
join public.civic_genome_lifecycle_event_v2 event on event.genome_bill_id=revision.genome_bill_id and event.source_event_key=source_key.source_key
where event.source_bill_id=any($1::integer[]) and event.event_type<>'source_tombstone'
group by event.state_code,event.source_bill_id) velocity
         on velocity.source_bill_id = requested.source_bill_id
       left join (select * from public.docket_bill_next_floor_event
                  where bill_id = any($1::integer[])) next_event
         on next_event.bill_id = requested.source_bill_id;
