create table public.civic_genome_lifecycle_event_v2 (lifecycle_event_id uuid, genome_bill_id uuid, bill_id uuid, state_code text, source_bill_id integer, source_provider text, source_event_key text, source_sequence integer, source_duplicate_sequence integer, event_type text, valid_at timestamptz, effective_at timestamptz, observed_at timestamptz, state_position_after text, action_text text, chamber_code text, importance integer, source_trace jsonb, event_payload_json jsonb, source_input_hash text, supersedes_lifecycle_event_id uuid, created_at timestamptz);
create table public.civic_genome_lifecycle_source_revision_v3 (source_revision_id uuid, genome_bill_id uuid, source_bill_id integer, source_provider text, observed_at timestamptz, source_revision_hash text, source_payload_hash text, source_event_keys text[], event_count integer, prior_source_revision_id uuid, revision_payload_json jsonb, created_at timestamptz);
create table public.docket_calendar_event_observation (observation_id uuid, bill_id integer, event_hash text, event_date date, event_time time, event_type_raw text, event_type_id integer, event_class text, location text, description text, source_detail_fetched_at timestamptz, observed_at timestamptz, retracted_at timestamptz);
create view public.v_civic_genome_lifecycle_event_current_v3 as  WITH latest_revision AS (
         SELECT DISTINCT ON (revision_1.genome_bill_id) revision_1.source_revision_id,
            revision_1.genome_bill_id,
            revision_1.source_bill_id,
            revision_1.source_provider,
            revision_1.observed_at,
            revision_1.source_revision_hash,
            revision_1.source_payload_hash,
            revision_1.source_event_keys,
            revision_1.event_count,
            revision_1.prior_source_revision_id,
            revision_1.revision_payload_json,
            revision_1.created_at
           FROM civic_genome_lifecycle_source_revision_v3 revision_1
          ORDER BY revision_1.genome_bill_id, revision_1.observed_at DESC, revision_1.created_at DESC, revision_1.source_revision_id DESC
        )
 SELECT event.lifecycle_event_id,
    event.genome_bill_id,
    event.bill_id,
    event.state_code,
    event.source_bill_id,
    event.source_provider,
    event.source_event_key,
    event.source_sequence,
    event.source_duplicate_sequence,
    event.event_type,
    event.valid_at,
    event.effective_at,
    event.observed_at,
    event.state_position_after,
    event.action_text,
    event.chamber_code,
    event.importance,
    event.source_trace,
    event.event_payload_json,
    event.source_input_hash,
    event.supersedes_lifecycle_event_id,
    event.created_at,
    revision.source_revision_id AS current_source_revision_id,
    revision.source_revision_hash AS current_source_revision_hash,
    revision.observed_at AS current_revision_observed_at,
    'current'::text AS canonical_status,
        CASE
            WHEN event.valid_at > revision.observed_at THEN 'future_dated_provider_record'::text
            ELSE 'confirmed_provider_record'::text
        END AS temporal_status
   FROM latest_revision revision
     CROSS JOIN LATERAL unnest(revision.source_event_keys) source_key(source_key)
     JOIN civic_genome_lifecycle_event_v2 event ON event.genome_bill_id = revision.genome_bill_id AND event.source_event_key = source_key.source_key
  WHERE event.event_type <> 'source_tombstone'::text;
create view public.docket_calendar_current as  SELECT DISTINCT ON (bill_id, event_hash) bill_id,
    event_hash,
    event_date,
    event_time,
    event_type_raw,
    event_type_id,
    event_class,
    location,
    description,
    source_detail_fetched_at,
    observed_at
   FROM docket_calendar_event_observation
  WHERE retracted_at IS NULL
  ORDER BY bill_id, event_hash, source_detail_fetched_at DESC;
create view public.docket_bill_next_floor_event as  SELECT bill_id,
    min(event_date) AS next_event_date,
    (array_agg(event_class ORDER BY event_date, event_time))[1] AS next_event_class,
    (array_agg(description ORDER BY event_date, event_time))[1] AS next_event_description,
    (array_agg(location ORDER BY event_date, event_time))[1] AS next_event_location,
    count(*) AS upcoming_floor_events
   FROM docket_calendar_current
  WHERE (event_class = ANY (ARRAY['floor_reading'::text, 'floor_action'::text])) AND event_date >= CURRENT_DATE
  GROUP BY bill_id;
create view public.docket_bill_velocity as  SELECT state_code,
    source_bill_id,
    (array_agg(genome_bill_id))[1] AS genome_bill_id,
    count(*) FILTER (WHERE observed_at > (now() - '14 days'::interval)) AS events_14d,
    count(*) FILTER (WHERE event_type = 'amended'::text AND observed_at > (now() - '7 days'::interval)) AS amended_7d,
    round(COALESCE(sum((GREATEST(importance, 0) + 1)::numeric * exp((- EXTRACT(epoch FROM now() - observed_at)) / 86400.0 / 7.0)) FILTER (WHERE observed_at > (now() - '14 days'::interval)), 0::numeric), 4) + 2.0 * count(*) FILTER (WHERE event_type = 'amended'::text AND observed_at > (now() - '7 days'::interval))::numeric AS velocity_score,
    max(observed_at) AS last_event_at
   FROM v_civic_genome_lifecycle_event_current_v3
  GROUP BY state_code, source_bill_id;
