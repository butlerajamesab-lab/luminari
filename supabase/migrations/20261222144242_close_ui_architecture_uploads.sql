-- Limits the ui-architecture upload rule to the service role.
-- Files already in the bucket are not touched.
do $close$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'allow_insert_ui_arch'
  ) then
    alter policy allow_insert_ui_arch on storage.objects to service_role;
  end if;
end
$close$;
