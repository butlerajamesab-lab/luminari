-- 2026-12-01 anon read closure, remainder. Applied as migration 20261201184640 with Alexander's yes.
-- Why: the 2026-11-24 closure (ANON_READ_CLOSURE_2026-11-24.sql) listed 72 tables, but on 2026-12-01
-- 14 of them (address_audit_v3_13 .. canonical_signal_registry) still had anon SELECT. That closure
-- was run outside the migration ledger and no later re-grant was found, so part of it most likely never applied.
-- Also closed: agency_forms, atlas_lighthouse_signal_bridge_v1 (open read-to-anyone policy),
-- and three alert tables that had RLS off with full anon read/write (all three held 0 rows).
-- Checked before: no client or anon-key server code reads these tables; Supabase REST logs showed no
-- table reads in the sampled days; the app connects as postgres (owner), which RLS does not restrict.
-- Note: with RLS on and no policies, `authenticated` can no longer reach the alert tables through
-- PostgREST either (it previously had full write). The server path is unchanged.
-- Verified after: 0 public tables with an open read-to-anyone policy and anon SELECT; 0 RLS-off tables
-- with any anon privilege; RLS on for all 3 alert tables.
--
-- RESTORE (run to undo exactly):
grant select on public.address_audit_v3_13 to anon;
grant select on public.advocacy_organizations to anon;
grant select on public.advocacy_targets_v3_13 to anon;
grant select on public.agencies_registry to anon;
grant select on public.agency_forms to anon;
grant select on public.api_source_registry to anon;
grant select on public.atlas_lighthouse_deadline_bridge_v1 to anon;
grant select on public.atlas_lighthouse_legal_bridge_v1 to anon;
grant select on public.atlas_lighthouse_resource_bridge_v1 to anon;
grant select on public.atlas_lighthouse_signal_bridge_v1 to anon;
grant select on public.benefits_cascade_stages to anon;
grant select on public.canonical_contradiction_registry to anon;
grant select on public.canonical_pathway_registry to anon;
grant select on public.canonical_procedural_state_registry to anon;
grant select on public.canonical_room_registry to anon;
grant select on public.canonical_signal_registry to anon;
grant select, insert, update, delete on public.alert_subscriptions to anon;
grant select, insert, update, delete on public.alert_events to anon;
grant select, insert, update, delete on public.alert_delivery_log to anon;
alter table public.alert_subscriptions disable row level security;
alter table public.alert_events disable row level security;
alter table public.alert_delivery_log disable row level security;
