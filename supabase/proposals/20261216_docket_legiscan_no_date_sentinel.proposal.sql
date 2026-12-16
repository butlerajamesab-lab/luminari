-- LegiScan sends texts[].date = '1969-12-31' (Unix time 0 shown in US time)
-- when it has no date for a print, the same way it sends '0000-00-00'.
-- Intake turned only '0000-00-00' into null, so 3,570 prints (CO 3,562,
-- NY 8) carried a 1969 date. This adds '1969-12-31' to the same rule in
-- both places (text and amendment) and clears the stored copies. The raw
-- value stays in latest_metadata.provider_payload, which is also the undo.
-- Prints pinned by an open run-scoped admission are left until that run
-- closes, so a run in progress keeps the inputs it started with.
do $migration$
declare
  v_def text;
  v_old constant text := $q$and v_document ->> 'date' <> '0000-00-00' then$q$;
  v_new constant text := $q$and v_document ->> 'date' not in ('0000-00-00', '1969-12-31') then$q$;
  v_cleared integer;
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

  update public.docket_bill_source_document document
     set provider_date = null
   where document.provider_date = date '1969-12-31'
     and document.latest_metadata -> 'provider_payload' ->> 'date' = '1969-12-31'
     and not exists (
       select 1
         from public.docket_run_scoped_admission admission
        where admission.source_document_key = document.source_document_key
          and admission.opened_at is not null
          and admission.closed_at is null
     );
  get diagnostics v_cleared = row_count;
  raise notice 'docket_legiscan_no_date_sentinel cleared=%', v_cleared;
end
$migration$;
