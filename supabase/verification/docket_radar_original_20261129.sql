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
       left join (select * from public.docket_bill_velocity
                  where source_bill_id = any($1::integer[])) velocity
         on velocity.source_bill_id = requested.source_bill_id
       left join (select * from public.docket_bill_next_floor_event
                  where bill_id = any($1::integer[])) next_event
         on next_event.bill_id = requested.source_bill_id;
