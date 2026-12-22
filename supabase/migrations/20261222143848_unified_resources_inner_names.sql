-- Rewrites the inner camelCase names of public.unified_resources in snake_case.
-- The view's columns, rows and grants stay the same.
do $rename$
declare
  definition text := pg_get_viewdef('public.unified_resources'::regclass);
  old_name text;
  new_name text;
begin
  for old_name in
    select distinct m[1] from regexp_matches(definition, '"([a-z]+[A-Z][A-Za-z]*)"', 'g') m
  loop
    new_name := lower(regexp_replace(old_name, '([A-Z])', '_\1', 'g'));
    if new_name in ('source_table', 'source_id') then
      new_name := 'resource_' || new_name;  -- the subquery already has the plain name
    end if;
    definition := replace(definition, '"' || old_name || '"', new_name);
  end loop;
  execute 'create or replace view public.unified_resources with (security_invoker = true) as ' || definition;
end
$rename$;
