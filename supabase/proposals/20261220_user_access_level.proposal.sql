-- Lighthouse database (wepxlinwbjrkqdzkqpar). Login plan step 6.
-- Alexander decided (2026-12-07): access levels guided (the person seeking
-- help), advocate (whoever helps them) and professional (lawyers, government
-- staff, legislators); people choose advocate or professional themselves when
-- they create an account. Admin is not a level here: it stays public.users.role
-- and belongs to Alexander's account only.
--
-- A separate table, so no existing query on public.users changes shape.
-- An account with no row here is read as guided.
create table if not exists public.user_access_level (
  user_id integer primary key references public.users(id) on delete cascade,
  access_level text not null check (access_level in ('guided', 'advocate', 'professional')),
  chosen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_access_level enable row level security;
revoke all on public.user_access_level from anon, authenticated;
