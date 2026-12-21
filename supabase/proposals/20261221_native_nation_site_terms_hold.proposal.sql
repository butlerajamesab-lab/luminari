-- Lighthouse database (wepxlinwbjrkqdzkqpar).
-- Hold list for Native Nations site capture: the nations whose own terms bar
-- scripted reading or copying, or whose terms page could not be read. The
-- capture worker (server/native-nation-site-capture.ts) skips every nation with
-- an open hold, and the pages already stored for that nation are held with it:
-- nothing may quote or show them while the hold is open. No stored page is
-- changed or removed. A hold is released, never deleted: set released_at and
-- release_note when the nation gives its permission. Nothing here is public.
create table if not exists public.native_nation_site_terms_hold_v1 (
  hold_id bigint generated always as identity primary key,
  nation_key text not null references public.native_nation_registry_v1 (nation_key),
  hold_class text not null check (
    hold_class in ('bars_scripted_access', 'bars_copying', 'terms_unread')
  ),
  terms_url text,
  terms_wording text,
  evidence_ref text not null,
  held_at timestamptz not null default now(),
  released_at timestamptz,
  release_note text,
  check ((released_at is null) = (release_note is null))
);

create unique index if not exists native_nation_site_terms_hold_v1_open_key
  on public.native_nation_site_terms_hold_v1 (nation_key)
  where released_at is null;

alter table public.native_nation_site_terms_hold_v1 enable row level security;
revoke all on public.native_nation_site_terms_hold_v1 from public, anon, authenticated, service_role;
