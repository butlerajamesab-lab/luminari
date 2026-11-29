-- Disposable replay: the actual migration must install the shared query and preserve cached results.
DO $verify$
BEGIN
  IF pg_get_viewdef('public.v_anomaly_viewfinder_live_v1'::regclass,true) NOT LIKE '%relevant_current_objects%'
    OR pg_get_viewdef('public.mv_anomaly_viewfinder_live_v1'::regclass,true) NOT LIKE '%relevant_current_objects%'
    OR NOT EXISTS (SELECT 1 FROM public.mv_anomaly_viewfinder_live_v1)
    OR EXISTS (SELECT * FROM public.mv_anomaly_viewfinder_live_v1 EXCEPT ALL SELECT * FROM public.mv_anomaly_viewfinder_pre_shared_20261129)
    OR EXISTS (SELECT * FROM public.mv_anomaly_viewfinder_pre_shared_20261129 EXCEPT ALL SELECT * FROM public.mv_anomaly_viewfinder_live_v1) THEN
    RAISE EXCEPTION 'Viewfinder installation or exact output check failed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class m JOIN pg_class v ON v.oid='public.v_anomaly_viewfinder_live_v1'::regclass
    WHERE m.oid='public.mv_anomaly_viewfinder_live_v1'::regclass
    AND m.relacl @> v.relacl AND m.relacl <@ v.relacl
  ) THEN RAISE EXCEPTION 'Viewfinder cache privileges differ from preserved live view'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.mv_anomaly_viewfinder_live_v1_jurisdiction_code_idx'::regclass AND indrelid='public.mv_anomaly_viewfinder_live_v1'::regclass AND indisvalid AND indisunique)
    OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='public.mv_anomaly_viewfinder_live_v1_jurisdiction_name_idx'::regclass AND indrelid='public.mv_anomaly_viewfinder_live_v1'::regclass AND indisvalid)
    OR NOT has_table_privilege('service_role','public.mv_anomaly_viewfinder_live_v1','SELECT')
    OR has_table_privilege('anon','public.mv_anomaly_viewfinder_live_v1','SELECT')
    OR has_table_privilege('authenticated','public.mv_anomaly_viewfinder_live_v1','SELECT')
    OR has_table_privilege('service_role','public.mv_anomaly_viewfinder_pre_shared_20261129','SELECT') THEN
    RAISE EXCEPTION 'Viewfinder indexes or ACL mismatch';
  END IF;
END
$verify$;
REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_anomaly_viewfinder_live_v1;
