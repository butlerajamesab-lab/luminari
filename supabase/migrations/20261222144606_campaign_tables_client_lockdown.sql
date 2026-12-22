-- Restores the lockdown from 20260909143000 on three tables that had regained
-- browser-role permissions. The server's own access is unchanged.
revoke all on table public.campaigns, public.campaign_actions, public.campaign_outcomes
  from anon, authenticated;
