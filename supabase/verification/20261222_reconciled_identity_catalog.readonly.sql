-- Read-only. Fingerprints every object the sixteen reconciled migrations create
-- or change. Run it on production and on a database built from
-- supabase/migrations; the two result sets must be equal.
with rel(name) as (
  values ('public.alert_subscriptions'), ('public.alert_events'), ('public.alert_delivery_log'),
    ('public.signal_publications'), ('public.civic_genome_bill_version'),
    ('public.civic_genome_legislative_version_queue'), ('public.docket_amendment_base_receipt'),
    ('public.docket_bill_processing_queue'), ('public.docket_bill_sponsor_v1'),
    ('public.docket_roll_call_v1'), ('public.docket_roll_call_vote_v1'),
    ('public.docket_bill_supplement_v1'), ('public.tribal_leadership_snapshot_v1'),
    ('public.native_nation_registry_v1'), ('public.native_nation_site_capture_v1'),
    ('public.civic_genome_bill'), ('public.docket_legiscan_bulk_member_receipt'),
    ('tribal_council_gate.section'), ('tribal_council_gate.field'), ('tribal_council_gate.layout'),
    ('tribal_council_gate.council_contact'), ('tribal_council_gate.council_member'),
    ('tribal_council_gate.council_decision'), ('tribal_council_gate.outreach_letter'),
    ('tribal_council_gate.access_log')
), r as (select name, to_regclass(name) as id from rel), facts as (
  select 'columns' as kind, name as identity, (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || a.attidentity::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), E'\n' order by a.attname)
    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where a.attrelid = r.id and a.attnum > 0 and not a.attisdropped) as evidence from r
  union all
  select 'constraints', name, (select string_agg(conname || ' ' || pg_get_constraintdef(oid), E'\n' order by conname) from pg_constraint where conrelid = r.id and contype <> 'n') from r
  union all
  select 'indexes', name, (select string_agg(pg_get_indexdef(indexrelid) || ' ' || indisvalid, E'\n' order by indexrelid::regclass::text) from pg_index where indrelid = r.id) from r
  union all
  select 'triggers', name, (select string_agg(pg_get_triggerdef(oid) || ' ' || tgenabled::text, E'\n' order by tgname) from pg_trigger where tgrelid = r.id and not tgisinternal) from r
  union all
  select 'access', name, (select 'rls=' || c.relrowsecurity || E'\n' || coalesce((select string_agg(coalesce(g.rolname, 'public') || ' ' || x.privilege_type, E'\n' order by coalesce(g.rolname, 'public'), x.privilege_type) from aclexplode(c.relacl) x left join pg_roles g on g.oid = x.grantee), '') from pg_class c where c.oid = r.id) from r
  union all
  select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid) || coalesce((select string_agg(coalesce(g.rolname, 'public') || ' ' || x.privilege_type, E'\n' order by coalesce(g.rolname, 'public')) from aclexplode(p.proacl) x left join pg_roles g on g.oid = x.grantee), '')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'tribal_council_gate'
    or (n.nspname = 'public' and p.proname in ('register_docket_legislative_version_spine', 'civic_genome_bill_version_no_bare_amendment_v1', 'docket_amendment_base_receipt_append_only', 'docket_amendment_base_evidence_v1',
      'civic_genome_normalized_source_history_v3_unscoped', 'process_live_signal_through_gate', 'run_signal_promotion_batch_v1'))
  union all
  select 'view', c.oid::regclass::text, pg_get_viewdef(c.oid) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'v' and (n.nspname = 'tribal_council_gate' or pg_get_viewdef(c.oid) like '%tribal_council_gate.%')
)
select kind, identity, md5(coalesce(evidence, 'none')) as fingerprint, evidence is null as empty
from facts order by kind, identity;
