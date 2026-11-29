-- Disposable fresh replay only. This stage must not activate the writer.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $verify$
DECLARE
  keys text[] := ARRAY['disposable-verification/a.docx','disposable-verification/b.docx'];
  h text := encode(sha256(convert_to(to_jsonb(keys)::text,'UTF8')),'hex');
  old_time timestamptz := '2026-11-28 00:00:00+00';
  first_time timestamptz := '2026-11-29 00:00:00+00';
  last_time timestamptz := '2026-11-29 00:05:00+00';
  relation_name text;
BEGIN
  -- Fresh replay includes the whole forward chain. The exact old writer
  -- must remain installed until the explicit phase 3 migration is present.
  IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261129190342') THEN
    IF md5(pg_get_functiondef('public.sync_luminari_corpus_source_manifest_v2()'::regprocedure))
       <> '0957f39fd538cc287fe90632a0d1e3d3' THEN
      RAISE EXCEPTION 'Phase 1 altered the manifest writer';
    END IF;
  ELSIF position('insert into public.luminari_corpus_manifest_observation_v1' in pg_get_functiondef('public.sync_luminari_corpus_source_manifest_v2()'::regprocedure))=0 THEN
    RAISE EXCEPTION 'Phase 3 did not install observation writer';
  END IF;
  FOREACH relation_name IN ARRAY ARRAY[
    'public.luminari_corpus_manifest_membership_v1','public.luminari_corpus_manifest_observation_v1'
  ] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=relation_name::regclass)
       OR has_table_privilege('anon',relation_name,'SELECT')
       OR has_table_privilege('authenticated',relation_name,'SELECT')
       OR NOT has_table_privilege('service_role',relation_name,'SELECT')
       OR has_table_privilege('service_role',relation_name,'INSERT')
       OR has_table_privilege('service_role',relation_name,'UPDATE')
       OR has_table_privilege('service_role',relation_name,'DELETE')
       OR has_table_privilege('service_role',relation_name,'TRUNCATE') THEN
      RAISE EXCEPTION 'Unexpected receipt access boundary: %', relation_name;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','public.luminari_corpus_effective_observed_at_v1(text,timestamptz)','EXECUTE')
     OR has_function_privilege('authenticated','public.luminari_corpus_effective_observed_at_v1(text,timestamptz)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.luminari_corpus_effective_observed_at_v1(text,timestamptz)','EXECUTE')
     OR (SELECT prosecdef FROM pg_proc WHERE oid='public.luminari_corpus_effective_observed_at_v1(text,timestamptz)'::regprocedure) THEN
    RAISE EXCEPTION 'Unexpected observation reader access boundary';
  END IF;
  IF public.luminari_corpus_effective_observed_at_v1(keys[1],old_time) IS DISTINCT FROM old_time THEN
    RAISE EXCEPTION 'Empty-ledger fallback failed';
  END IF;
  INSERT INTO public.luminari_corpus_manifest_membership_v1(membership_hash,physical_artifact_keys)
  VALUES(h,keys);
  INSERT INTO public.luminari_corpus_manifest_observation_v1(observed_at,membership_hash)
  VALUES(first_time,h),(last_time,h);
  IF public.luminari_corpus_effective_observed_at_v1(keys[1],old_time) IS DISTINCT FROM last_time
     OR public.luminari_corpus_effective_observed_at_v1('disposable-verification/absent.docx',old_time) IS DISTINCT FROM old_time
     OR public.luminari_corpus_effective_observed_at_v1(keys[2],last_time+interval '1 day') IS DISTINCT FROM last_time+interval '1 day' THEN
    RAISE EXCEPTION 'Effective observation reader returned incorrect evidence time';
  END IF;
END
$verify$;
ROLLBACK;
