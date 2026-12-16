-- LegiScan sends texts[].date = '1969-12-31' (Unix time 0 shown in US time)
-- when it has no date for a print, the same way it sends '0000-00-00'.
-- Intake turned only '0000-00-00' into null, so 3,570 prints (CO 3,562,
-- NY 8) carried a 1969 date. This adds '1969-12-31' to the same rule in
-- both places (text and amendment). Intake keeps an existing date when a
-- new one is null (provider_date = coalesce(excluded, existing)), so the
-- stored copies are cleared by the companion step
-- 20261216_docket_legiscan_no_date_sentinel.clear_stored.sql, which is safe
-- to run again (after the open 100-bill run closes, for its 2 prints).
do $migration$
declare
  v_def text;
  v_old constant text := $q$and v_document ->> 'date' <> '0000-00-00' then$q$;
  v_new constant text := $q$and v_document ->> 'date' not in ('0000-00-00', '1969-12-31') then$q$;
begin
  v_def := pg_get_functiondef(
    'public.register_docket_legislative_version_spine(integer,boolean)'::regprocedure
  );
  if md5(v_def) <> 'e8e33e853cb5115acc4404bd6e6f8196' then
    raise exception 'register_docket_legislative_version_spine_drift:%', md5(v_def);
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'register_docket_legislative_version_spine_rule_count';
  end if;
  execute replace(v_def, v_old, v_new);
end
$migration$;
