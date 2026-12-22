-- Lighthouse database (wepxlinwbjrkqdzkqpar).
-- 1. Two tables for patterns counted from official records: the counting rule,
--    and one count beside its total for each place. There is no score column.
--    They are separate from pattern_registry because exports and pages open to
--    any signed-in user read that table, and these stay behind the admin gate.
--    The counts are loaded separately and are not in this file.
-- 2. Sets aside pattern entries with no evidence behind them, keeping each row
--    whole in pattern_set_aside_record: starter rows typed in on 2026-04-12
--    with no signals, and trend rows from one 2026-05-14 run that were shown as
--    patterns. The trend rows stay where they are; the pattern view skips them.

create table public.counted_pattern (
  pattern_key text primary key,
  subject text not null,
  pattern_id text not null,
  part smallint not null default 1,
  name text not null,
  unit text not null,
  count_rule text not null,
  total_rule text not null,
  note text,
  missing_piece text,
  is_candidate boolean not null default false,
  source_name text not null,
  source_release text not null,
  source_seal text not null,
  rules_version text not null,
  rules_sha256 text not null,
  rules_written_on date not null,
  loaded_at timestamptz not null default now(),
  constraint counted_pattern_candidate_names_missing_piece
    check (not is_candidate or missing_piece is not null)
);

create table public.counted_pattern_place (
  pattern_key text not null references public.counted_pattern (pattern_key) on delete cascade,
  place_code text not null,
  counted integer,
  total integer not null,
  source_seal text not null,
  primary key (pattern_key, place_code),
  constraint counted_pattern_place_total_check check (total >= 0),
  constraint counted_pattern_place_counted_check
    check (counted is null or (counted >= 0 and counted <= total))
);

comment on column public.counted_pattern_place.counted is
  'Null means the source bundle does not raise this for the place. It is not a zero.';

create table public.pattern_set_aside_record (
  set_aside_id bigint generated always as identity primary key,
  source_table text not null,
  source_key text not null,
  pattern_id text not null,
  reason text not null,
  source_row jsonb not null,
  set_aside_at timestamptz not null default now(),
  unique (source_table, source_key)
);

alter table public.counted_pattern enable row level security;
alter table public.counted_pattern_place enable row level security;
alter table public.pattern_set_aside_record enable row level security;
revoke all on public.counted_pattern, public.counted_pattern_place, public.pattern_set_aside_record
  from public, anon, authenticated;
grant select, insert, update, delete
  on public.counted_pattern, public.counted_pattern_place, public.pattern_set_aside_record
  to service_role;

insert into public.pattern_set_aside_record (source_table, source_key, pattern_id, reason, source_row)
select 'pattern_registry', registry.id::text, registry.pattern_id,
       'Starter row typed in on 2026-04-12 with a score and no signals behind it.',
       to_jsonb(registry)
  from public.pattern_registry registry
 where registry.created_at = 1776031808687
   and coalesce(registry.signal_count, 0) = 0
   and registry.first_detected is null;

delete from public.pattern_registry registry
 using public.pattern_set_aside_record record
 where record.source_table = 'pattern_registry'
   and record.source_key = registry.id::text
   and record.source_row = to_jsonb(registry);

insert into public.pattern_set_aside_record (source_table, source_key, pattern_id, reason, source_row)
select 'trend_registry', trend.id::text, trend.pattern_id,
       'Trend from one 2026-05-14 run, shown as a pattern with a score and no total to compare with.',
       to_jsonb(trend)
  from public.trend_registry trend
 where trend.pattern_id is not null
   and coalesce(trend.is_current, true)
   and coalesce(trend.current_signal_count, 0) > 0
   and trend.created_at >= '2026-05-14' and trend.created_at < '2026-05-15';

create or replace view public.v_active_patterns
with (security_invoker = true)
as
 SELECT pattern_id,
    ((initcap(replace(COALESCE(domain, 'unclassified'::text), '_'::text, ' '::text)) || ' — '::text) || initcap(replace(trend_classification, '_'::text, ' '::text))) AS pattern_name,
    trend_classification AS pattern_type,
    domain,
    jurisdiction,
    current_signal_count AS signal_count,
    current_confidence_score AS confidence_score,
    NULL::integer AS geographic_spread,
    NULL::integer AS time_span_days,
    'active'::text AS decay_status,
    created_at AS first_detected,
    last_calculated AS last_confirmed,
    NULL::text[] AS harm_domains,
    NULL::text[] AS related_laws,
    NULL::text[] AS related_agencies,
    jsonb_build_object('source', 'v_active_trends', 'trend_id', trend_id, 'attribution_status', 'trend_only') AS metadata,
    created_at,
    updated_at
   FROM public.v_active_trends t
  WHERE pattern_id IS NOT NULL
    AND current_signal_count > 0
    AND NOT EXISTS (
      SELECT 1
        FROM public.pattern_set_aside_record record
       WHERE record.source_table = 'trend_registry'
         AND record.pattern_id = t.pattern_id
    );
