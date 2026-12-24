import { ALL_PLACES } from "@shared/jurisdiction-substrate";
import { getPool } from "./db-legacy";

export interface case_state {
  code: string;
  name: string;
}

export function find_place(written_place: string | null | undefined): case_state | null {
  const place = (written_place ?? "").trim().toLowerCase();
  const found = place && ALL_PLACES.find(({ code, name }) => code.toLowerCase() === place || name.toLowerCase() === place);
  return found ? { code: found.code, name: found.name } : null;
}

/**
 * The state the person set for a case: the one confirmed for its last review,
 * or the one picked at intake if it hasn't been reviewed. Null when neither is
 * set, or when what was confirmed isn't a state (a federal or tribal case).
 * Callers must say so; they must never fill in a state of their own.
 */
export async function read_case_state(case_id: number): Promise<case_state | null> {
  const { rows } = await getPool().query<{ written_place: string | null }>(
    `select coalesce(nullif(btrim(s.metadata #>> '{last_governed_execution,jurisdiction}'), ''),
                     s.metadata #>> '{stabilization,state_code}') as written_place
       from public.case_identity_bridge cib
       join public.case_intake_links cil on cil.case_uuid = cib.case_uuid
       join public.intake_sessions s on s.intake_session_id = cil.intake_session_id
      where cib.legacy_case_id = $1::integer
        and cil.is_primary = true
        and cil.link_type = 'primary_projection'
        and s.session_type = 'live'
        and s.entry_channel = 'upload'
      order by s.created_at desc
      limit 1`,
    [case_id],
  );
  return find_place(rows[0]?.written_place);
}
