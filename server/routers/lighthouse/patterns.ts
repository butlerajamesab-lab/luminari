/**
 * lighthouse/patterns.ts
 *
 * Read-only patterns counted from official records: one count beside its total
 * for each place, with the counting rule and the source. No scores or ranks.
 * Admin only until Alexander says these can be public.
 */
import { sql } from "drizzle-orm";
import { adminProcedure, router } from "../../_core/trpc.js";
import { db } from "../../db.js";

export interface CountedPatternPlace {
  place_code: string;
  /** Null means the source does not raise this for the place. It is not a zero. */
  counted: number | null;
  total: number;
}

export interface CountedPattern {
  pattern_key: string;
  subject: string;
  pattern_id: string;
  part: number;
  name: string;
  unit: string;
  count_rule: string;
  total_rule: string;
  note: string | null;
  missing_piece: string | null;
  is_candidate: boolean;
  source_name: string;
  source_release: string;
  source_seal: string;
  rules_version: string;
  rules_written_on: string;
  places: CountedPatternPlace[];
}

export const lighthousePatternsRouter = router({
  counted: adminProcedure.query(async () => {
    const result = await db.execute(sql`
      select pattern.pattern_key, pattern.subject, pattern.pattern_id, pattern.part,
             pattern.name, pattern.unit, pattern.count_rule, pattern.total_rule,
             pattern.note, pattern.missing_piece, pattern.is_candidate,
             pattern.source_name, pattern.source_release, pattern.source_seal,
             pattern.rules_version, pattern.rules_written_on::text as rules_written_on,
             jsonb_agg(
               jsonb_build_object(
                 'place_code', place.place_code,
                 'counted', place.counted,
                 'total', place.total
               ) order by place.place_code
             ) as places
        from public.counted_pattern pattern
        join public.counted_pattern_place place using (pattern_key)
       group by pattern.pattern_key
       order by pattern.subject, pattern.pattern_id, pattern.part
    `);
    const rows = Array.isArray(result) ? result : (result as { rows: unknown[] }).rows;
    return { patterns: rows as CountedPattern[] };
  }),
});
