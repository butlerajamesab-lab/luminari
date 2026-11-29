-- Catalog only: no row contents, no schema changes.
with relations as (
  select 'relation'::text as kind,n.nspname||'.'||c.relname as identity,
    jsonb_build_object(
      'owner',pg_get_userbyid(c.relowner),'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
      'acl',coalesce((select jsonb_agg(jsonb_build_array(case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable) from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a),'[]'::jsonb),
      'columns',(select jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
      'constraints',(select jsonb_agg(pg_get_constraintdef(k.oid) order by pg_get_constraintdef(k.oid)) from pg_constraint k where k.conrelid=c.oid),
      'indexes',(select jsonb_agg(jsonb_build_array(pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready) order by pg_get_indexdef(i.indexrelid)) from pg_index i where i.indrelid=c.oid),
      'triggers',(select jsonb_agg(jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled) order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal),
      'policies',(select jsonb_agg(jsonb_build_array(polname,polcmd,polpermissive,(select jsonb_agg(case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end order by case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end) from unnest(polroles) role_oid),pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid)) order by polname) from pg_policy where polrelid=c.oid)
    ) as evidence
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('alert_subscriptions','alert_events','alert_delivery_log','signal_publications','docket_bill_sponsor_v1','docket_roll_call_v1','docket_roll_call_vote_v1','docket_bill_supplement_v1','tribal_leadership_snapshot_v1','native_nation_registry_v1','native_nation_site_capture_v1','docket_amendment_base_receipt','civic_genome_legislative_version_queue','civic_genome_bill_version','docket_bill_processing_queue','civic_genome_bill')
), functions as (
  select 'function'::text as kind,n.nspname||'.'||p.oid::regprocedure::text as identity,
    jsonb_build_object('definition_md5',md5(pg_get_functiondef(p.oid)),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'config',p.proconfig,
      'acl',coalesce((select jsonb_agg(jsonb_build_array(case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),'[]'::jsonb)) as evidence
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('register_docket_legislative_version_spine','civic_genome_bill_version_no_bare_amendment_v1','docket_amendment_base_evidence_v1','docket_amendment_base_receipt_append_only','process_live_signal_through_gate','run_signal_promotion_batch_v1','civic_genome_normalized_source_history_v3_unscoped','version_queue_admission_policy_v1','civic_genome_version_queue_parity_backfill_v1','release_budget_headroom_holds_v1','hold_deliberated_eligible_versions_v1','civic_genome_one_intake_path_guard_v1','process_docket_bill_detail_derived_work_v1','civic_genome_admission_window_v1')
), combined as (select * from relations union all select * from functions)
select kind,identity,evidence from combined order by kind,identity;
