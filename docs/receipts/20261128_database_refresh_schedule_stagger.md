# Database refresh schedule stagger — 2026-11-28

Production Lighthouse project wepxlinwbjrkqdzkqpar. Both existing cron jobs were confirmed active, and recent run history showed simultaneous starts every half hour. At 21:30 UTC Viewfinder took 51.11 seconds and legal authority catalog 6.18 seconds; at 21:00 UTC they took 63.97 and 18.14 seconds respectively. The geocode timer also runs every 15 minutes.

| Job | Before | After |
|---|---|---|
| 8 refresh_mv_anomaly_viewfinder_live_v1 | */30 * * * * | 5,35 * * * * |
| 9 refresh_legal_authority_catalog_v2 | */30 * * * * | 10,40 * * * * |
| 4 geocode-queue-worker-timer | */15 * * * * | unchanged |

Applied in one guarded transaction using existing cron.alter_job; verified schedules, active flags and exact refresh commands afterward. No materialized view definition or legislative data changed; no migration history rewritten. Both refresh frequencies remain 30 minutes. The initial transition delays the next refresh by five and ten minutes respectively. This is a production operational configuration change, not an applied schema migration. A replay of historical migrations alone still recreates the original schedules; this receipt documents the intentional production override.

Rollback, if needed, after checking job names and current schedules:
```sql
select cron.alter_job(8,schedule:='*/30 * * * *');
select cron.alter_job(9,schedule:='*/30 * * * *');
```

Acceptance still pending: observe first successful runs under the new schedule and compare resource peaks. Staggering reduces simultaneous work, not the amount of work per refresh.
