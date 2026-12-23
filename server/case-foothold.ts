import { US_STATES, DISTRICT_OF_COLUMBIA, US_TERRITORIES } from "@shared/jurisdiction-substrate";
import type { FindHelpProblemKey } from "@shared/find-help";
import { getPool } from "./db-legacy";
import type { ClaimCandidate } from "./engines/intake-spine/layer-12-rights_and_duties_matrix";
import { read_canonical_case_layer_outputs } from "./intake-case-layer-reader";

const PLACES: ReadonlyArray<{ name: string; code: string }> = [...US_STATES, DISTRICT_OF_COLUMBIA, ...US_TERRITORIES];
const EVICTION_PROBLEM: FindHelpProblemKey = "housing_violation";

export interface person_deadline {
  description: string;
  date: string;
  is_irreversible: boolean;
}

/** What the case's intake session holds in its stabilization slot. */
export async function read_case_stabilization(case_id: number): Promise<Record<string, unknown>> {
  const result = await getPool().query<{ stabilization: unknown }>(
    `select session.metadata -> 'stabilization' as stabilization
       from public.case_identity_bridge bridge
       join public.case_intake_links link on link.case_uuid = bridge.case_uuid
       join public.intake_sessions session on session.intake_session_id = link.intake_session_id
      where bridge.legacy_case_id = $1::integer
        and link.is_primary = true
        and link.link_type = 'primary_projection'
        and session.session_type = 'live'
        and session.entry_channel = 'upload'
      order by session.created_at desc
      limit 1`,
    [case_id],
  );
  const value = result.rows[0]?.stabilization;
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function person_deadlines(value: unknown): person_deadline[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is person_deadline =>
    !!item
    && typeof item === "object"
    && typeof item.description === "string"
    && typeof item.date === "string"
    && typeof item.is_irreversible === "boolean");
}

/** The Find Help page for a case the engine read as an eviction, or null. */
export function eviction_find_help_path(
  candidates: ReadonlyArray<Pick<ClaimCandidate, "claim_type_id" | "jurisdiction">>,
): string | null {
  const eviction = candidates.find(candidate => candidate.claim_type_id === "eviction_unlawful");
  if (!eviction) return null;
  const written_place = eviction.jurisdiction.trim().toLowerCase();
  const place = PLACES.find(({ code, name }) =>
    code.toLowerCase() === written_place || name.toLowerCase() === written_place);
  return `/find-help?problem=${EVICTION_PROBLEM}${place ? `&state=${place.code}` : ""}`;
}

export async function read_case_foothold(case_id: number) {
  const [stabilization, rights] = await Promise.all([
    read_case_stabilization(case_id),
    read_canonical_case_layer_outputs<ClaimCandidate[]>(case_id, "rights_and_duties_matrix"),
  ]);
  return {
    dates: person_deadlines(stabilization.deadlines)
      .map(({ description, date }) => ({ description, date }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    find_help_path: eviction_find_help_path(rights.outputs.flatMap(output => output.data)),
  };
}
