-- Rollback for 20261216_docket_legiscan_no_date_sentinel.proposal.sql.
-- Restores the intake rule byte for byte and puts the 1969 dates back from
-- the raw LegiScan payload kept on every row.
do $rollback$
declare
  v_def text;
  v_new constant text := $q$and v_document ->> 'date' not in ('0000-00-00', '1969-12-31') then$q$;
  v_old constant text := $q$and v_document ->> 'date' <> '0000-00-00' then$q$;
begin
  v_def := pg_get_functiondef(
    'public.register_docket_legislative_version_spine(integer,boolean)'::regprocedure
  );
  execute replace(v_def, v_new, v_old);
  if md5(pg_get_functiondef(
    'public.register_docket_legislative_version_spine(integer,boolean)'::regprocedure
  )) <> 'e8e33e853cb5115acc4404bd6e6f8196' then
    raise exception 'rollback_did_not_restore_original';
  end if;
  update public.docket_bill_source_document
     set provider_date = date '1969-12-31'
   where provider_date is null
     and latest_metadata -> 'provider_payload' ->> 'date' = '1969-12-31';
end
$rollback$;
