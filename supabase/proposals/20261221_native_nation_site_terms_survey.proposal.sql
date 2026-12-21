-- Lighthouse database (wepxlinwbjrkqdzkqpar).
-- Result of the Native Nations site terms survey
-- (server/native-nation-terms-survey.ts): per nation, the terms-type links and
-- permission-type wording seen in pages ALREADY stored in
-- public.native_nation_site_capture_v1. The survey contacts no site and changes
-- no stored page. Rows are insert-only; each run has its own survey_run_id.
-- Nothing here is shown publicly. Additive only.
create table if not exists public.native_nation_site_terms_survey_v1 (
  survey_id bigint generated always as identity primary key,
  survey_run_id uuid not null,
  survey_version text not null,
  nation_key text not null references public.native_nation_registry_v1 (nation_key),
  pages_scanned integer not null,
  home_capture_id bigint references public.native_nation_site_capture_v1 (capture_id),
  signal text not null check (
    signal in ('none', 'terms_link', 'wording', 'terms_link_and_wording')
  ),
  terms_links jsonb not null,
  wording_hits jsonb not null,
  wording_hit_count integer not null,
  surveyed_at timestamptz not null default now(),
  unique (survey_run_id, nation_key)
);

alter table public.native_nation_site_terms_survey_v1 enable row level security;
revoke all on public.native_nation_site_terms_survey_v1 from public, anon, authenticated, service_role;
