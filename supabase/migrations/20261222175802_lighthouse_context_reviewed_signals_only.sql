create or replace function public.get_lighthouse_context_view(p_jurisdiction text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  requested text := replace(lower(trim(coalesce(p_jurisdiction, ''))), '-', '_');
  signals jsonb;
  summary jsonb;
begin
  if requested = '' then
    return jsonb_build_object(
      'jurisdiction', null, 'signals', '[]'::jsonb, 'cases', '[]'::jsonb, 'snapshots', '[]'::jsonb,
      'summary', jsonb_build_object('signal_count', 0, 'case_count', 0, 'snapshot_count', 0,
        'dominant_signal_type', null, 'avg_confidence', null, 'max_severity', null),
      'availability', jsonb_build_object('lighthouse', 'unavailable', 'errors', jsonb_build_array('jurisdiction_required')));
  end if;

  -- Signals carry their own jurisdiction. Staged signals have not passed review, so they are left out.
  with matched as (
    select ds.id, ds.signal_type, ds.title, ds.signal_description, ds.severity, ds.confidence_score,
           ds.approval_status, ds.jurisdiction, ds.created_at,
           case ds.severity::text when 'critical' then 4 when 'high' then 3 when 'medium' then 2 when 'low' then 1 end as severity_rank
      from public.detected_signals ds
     where replace(lower(ds.jurisdiction), '-', '_') = requested
       and ds.approval_status::text in ('promoted', 'live')
  )
  select coalesce(jsonb_agg(to_jsonb(matched) - 'severity_rank' order by id), '[]'::jsonb),
         jsonb_build_object(
           'signal_count', count(*), 'case_count', 0, 'snapshot_count', 0,
           'dominant_signal_type', (select signal_type from matched group by signal_type order by count(*) desc, signal_type limit 1),
           'avg_confidence', avg(confidence_score), 'max_severity', max(severity_rank))
    into signals, summary
    from matched;

  -- People's cases and their snapshots belong to their owners and are never returned here.
  return jsonb_build_object(
    'jurisdiction', p_jurisdiction, 'signals', signals, 'cases', '[]'::jsonb, 'snapshots', '[]'::jsonb,
    'summary', summary,
    'availability', jsonb_build_object('lighthouse', 'partial', 'errors', jsonb_build_array('case_records_not_shared')));
end;
$function$;
