// Docket authority freshness (decided by Alexander, 2026-12-19).
//
// A bill's Docket authority is current when either:
//   detail_after_list:     its LegiScan detail was fetched at or after the
//                          state list it belongs to, or
//   unchanged_change_hash: its detail is older than the list, but the bill's
//                          change_hash in that list equals the change_hash in
//                          its own detail fetch, so LegiScan says nothing
//                          changed since the detail was read.
//
// Anything else is stale and refused. Both hashes come from LegiScan
// responses already stored by Docket; this spends no LegiScan calls.

export type docket_authority_freshness_basis =
  | "detail_after_list"
  | "unchanged_change_hash";

export type docket_authority_freshness_input = {
  cache_fetched_at: string;
  docket_detail_fetched_at: string;
  list_change_hash: string | null;
  detail_change_hash: string | null;
};

const change_hash_pattern = /^[0-9a-f]{32}$/;

export function docket_authority_freshness(
  authority: docket_authority_freshness_input,
): docket_authority_freshness_basis | null {
  const cache_ms = Date.parse(authority.cache_fetched_at);
  const detail_ms = Date.parse(authority.docket_detail_fetched_at);
  if (!Number.isFinite(cache_ms) || !Number.isFinite(detail_ms)) return null;
  if (detail_ms >= cache_ms) return "detail_after_list";
  if (
    typeof authority.list_change_hash === "string"
    && change_hash_pattern.test(authority.list_change_hash)
    && authority.detail_change_hash === authority.list_change_hash
  ) {
    return "unchanged_change_hash";
  }
  return null;
}

// SQL: the two change hashes for one row of
// docket_current_authoritative_source_v1 (alias given). Only looked up when
// the detail is older than the list. The detail hash is read from the exact
// detail fetch the authority names (bill_id + fetched_at); if that fetch was
// since replaced, nothing matches and the row stays stale (fail closed).
export function docket_authority_change_hashes_lateral_sql(
  authority_alias: string,
  output_alias: string,
): string {
  const a = authority_alias;
  return `left join lateral (
           select detail.bill->>'change_hash' as detail_change_hash,
                  (select entry.value->>'change_hash'
                     from public.docket_bill_state_cache list
                     cross join lateral jsonb_array_elements(list.bills) entry(value)
                    where list.state = ${a}.state
                      and list.session_id = ${a}.session_id
                      and list.fetched_at = ${a}.cache_fetched_at
                      and entry.value->>'bill_id' = ${a}.source_bill_id::text
                    limit 1) as list_change_hash
             from public.docket_bill_detail_cache detail
            where ${a}.docket_detail_fetched_at < ${a}.cache_fetched_at
              and detail.bill_id = ${a}.source_bill_id
              and detail.fetched_at = ${a}.docket_detail_fetched_at
            limit 1
         ) ${output_alias} on true`;
}
