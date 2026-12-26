-- Keeps extractor leftovers out of public.unified_resources and keeps every whole office.
-- An earlier extractor stored single table cells, field names and second copies in
-- normalized_civic_resource, each with a program_id in its payload. Some of those cells
-- hold a whole office: a name on one line, then a line with a ten-digit phone or the original's
-- contact mark (211 lines and websites). Each of those also has a parsed copy (backfill
-- raw_parse_v1) under the office's own name. That copy stays.
-- Those offices are found through raw_table_cells. If that table is ever emptied or reloaded
-- with new ids, they leave this view without an error.
-- No row is deleted. A second run changes nothing.
do $filter$
declare
  definition text := pg_get_viewdef('public.unified_resources'::regclass);
  source_line constant text := 'FROM normalized_civic_resource ncr';
  office_rule constant text := $rule$
          WHERE (ncr.normalized_payload ->> 'program_id') IS NULL
             OR ((ncr.normalized_payload ->> 'backfill') = 'raw_parse_v1' AND EXISTS (
                  SELECT 1 FROM public.raw_table_cells cell
                  WHERE cell.id = substring(ncr.source_key from '^RTCELL_([0-9]{1,9})$')::integer
                    AND cell.cell_text ~ '\n(📞|.*[0-9]{3}[^0-9]{1,3}[0-9]{3}[^0-9]{1,2}[0-9]{4})'))$rule$;
begin
  if (length(definition) - length(replace(definition, source_line, ''))) / length(source_line) <> 1 then
    raise exception 'unified_resources does not read normalized_civic_resource exactly once';
  end if;
  if definition ~ (source_line || '\s+WHERE') then
    if position('raw_parse_v1' in definition) > 0 then
      raise notice 'unified_resources already keeps only offices; nothing to change';
      return;
    end if;
    raise exception 'unified_resources filters normalized_civic_resource in another way';
  end if;
  execute 'create or replace view public.unified_resources with (security_invoker = true) as '
    || replace(definition, source_line, source_line || office_rule);
end
$filter$;
