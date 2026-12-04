-- Approved by Alexander 2026-12-01. Restore SQL: receipts/security/ANON_READ_CLOSURE_REMAINDER_2026-12-01.sql
-- The statements that ran in production are kept verbatim in
-- supabase/verification/applied/20261201184640_anon_read_closure_remainder_and_alert_rls.sql.
-- These tables were created in production outside the migration history, so this
-- file applies the same changes only where each table exists (fresh replays skip them).
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'address_audit_v3_13', 'advocacy_organizations', 'advocacy_targets_v3_13',
    'agencies_registry', 'agency_forms', 'api_source_registry',
    'atlas_lighthouse_deadline_bridge_v1', 'atlas_lighthouse_legal_bridge_v1',
    'atlas_lighthouse_resource_bridge_v1', 'atlas_lighthouse_signal_bridge_v1',
    'benefits_cascade_stages', 'canonical_contradiction_registry',
    'canonical_pathway_registry', 'canonical_procedural_state_registry',
    'canonical_room_registry', 'canonical_signal_registry'
  ] loop
    if to_regclass('public.' || table_name) is not null then
      execute format('revoke select on public.%I from anon', table_name);
    end if;
  end loop;

  foreach table_name in array array['alert_subscriptions', 'alert_events', 'alert_delivery_log'] loop
    if to_regclass('public.' || table_name) is not null then
      execute format('alter table public.%I enable row level security', table_name);
      execute format('revoke select, insert, update, delete on public.%I from anon', table_name);
    end if;
  end loop;
end
$$;
