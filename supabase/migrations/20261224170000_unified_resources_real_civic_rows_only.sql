-- Keeps single table cells, field names and second copies out of public.unified_resources.
-- An earlier extractor stored them in normalized_civic_resource, each with a
-- program_id in its payload. The real offices there have none. No row is deleted.
do $filter$
declare
  definition text := pg_get_viewdef('public.unified_resources'::regclass);
  source_line constant text := 'FROM normalized_civic_resource ncr';
begin
  if (length(definition) - length(replace(definition, source_line, ''))) / length(source_line) <> 1 then
    raise exception 'unified_resources does not read normalized_civic_resource exactly once';
  end if;
  if position(source_line || E'\n          WHERE' in definition) > 0 then
    raise exception 'unified_resources already filters normalized_civic_resource';
  end if;
  execute 'create or replace view public.unified_resources with (security_invoker = true) as '
    || replace(definition, source_line, source_line || E'\n          WHERE (ncr.normalized_payload ->> ''program_id'') IS NULL');
end
$filter$;
