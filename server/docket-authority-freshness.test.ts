import { describe, expect, it } from "vitest";

import {
  docket_authority_change_hashes_lateral_sql,
  docket_authority_freshness,
} from "./docket-authority-freshness";

// Real values from Lighthouse, 2026-12-19: AR bill 2163703
// (text:2163703:3466456). Detail fetched Nov 23; AR list refreshed Dec 19;
// change_hash identical in both LegiScan responses.
const ar_2163703 = {
  cache_fetched_at: "2026-12-19 20:08:36.008+00",
  docket_detail_fetched_at: "2026-11-23 22:10:39.019781+00",
  list_change_hash: "26f191fd613ad3a408975e53c7b7658c",
  detail_change_hash: "26f191fd613ad3a408975e53c7b7658c",
};

describe("docket_authority_freshness", () => {
  it("accepts detail fetched at or after the state list", () => {
    expect(
      docket_authority_freshness({
        ...ar_2163703,
        docket_detail_fetched_at: ar_2163703.cache_fetched_at,
        list_change_hash: null,
        detail_change_hash: null,
      }),
    ).toBe("detail_after_list");
  });

  it("accepts older detail when LegiScan's change_hash is unchanged", () => {
    expect(docket_authority_freshness(ar_2163703)).toBe("unchanged_change_hash");
  });

  it("refuses older detail when the change_hash differs", () => {
    expect(
      docket_authority_freshness({
        ...ar_2163703,
        detail_change_hash: "f1f3e0c14055102a0882a51be27e2636",
      }),
    ).toBeNull();
  });

  it("refuses older detail when either hash is missing or malformed", () => {
    expect(docket_authority_freshness({ ...ar_2163703, list_change_hash: null })).toBeNull();
    expect(docket_authority_freshness({ ...ar_2163703, detail_change_hash: null })).toBeNull();
    expect(
      docket_authority_freshness({
        ...ar_2163703,
        list_change_hash: "",
        detail_change_hash: "",
      }),
    ).toBeNull();
    expect(
      docket_authority_freshness({
        ...ar_2163703,
        list_change_hash: "26F191FD613AD3A408975E53C7B7658C",
        detail_change_hash: "26F191FD613AD3A408975E53C7B7658C",
      }),
    ).toBeNull();
  });

  it("refuses unreadable timestamps", () => {
    expect(docket_authority_freshness({ ...ar_2163703, cache_fetched_at: "" })).toBeNull();
    expect(
      docket_authority_freshness({ ...ar_2163703, docket_detail_fetched_at: "not a time" }),
    ).toBeNull();
  });
});

describe("docket_authority_change_hashes_lateral_sql", () => {
  const sql = docket_authority_change_hashes_lateral_sql("a", "h");

  it("reads hashes only for detail older than the list", () => {
    expect(sql).toContain("where a.docket_detail_fetched_at < a.cache_fetched_at");
  });

  it("reads the detail hash from the exact detail fetch the authority names", () => {
    expect(sql).toContain("detail.bill_id = a.source_bill_id");
    expect(sql).toContain("detail.fetched_at = a.docket_detail_fetched_at");
  });

  it("reads the list hash from the exact state list the authority names", () => {
    expect(sql).toContain("list.state = a.state");
    expect(sql).toContain("list.session_id = a.session_id");
    expect(sql).toContain("list.fetched_at = a.cache_fetched_at");
    expect(sql).toContain("entry.value->>'bill_id' = a.source_bill_id::text");
    expect(sql.trim().endsWith(") h on true")).toBe(true);
  });
});
