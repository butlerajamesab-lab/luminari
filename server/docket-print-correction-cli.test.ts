import { describe, expect, it, vi } from "vitest";

vi.mock("dotenv/config", () => ({}));
vi.mock("./db", () => ({ getPool: vi.fn(), query_with_diagnostics: vi.fn() }));
vi.mock("./docket-print-correction", () => ({ correct_print_source: vi.fn() }));

import {
  NEW_YORK_STORED_SELECTION_SQL,
  NEW_YORK_STORED_SELECTION_TIMEOUT_MS,
  select_new_york_stored,
} from "./docket-print-correction-cli";

describe("select_new_york_stored", () => {
  it("selects the whole list once, under its own longer limit than the pool's 8 s", async () => {
    // A7215's three prints, the ids from the first live run.
    const rows = [
      { bill_version_id: "505a4d91-0000-0000-0000-000000000000" },
      { bill_version_id: "6b120015-0000-0000-0000-000000000000" },
      { bill_version_id: "f3e2655a-0000-0000-0000-000000000000" },
    ];
    const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });

    const ids = await select_new_york_stored(500, query as any);

    expect(ids).toEqual(rows.map(row => row.bill_version_id));
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(NEW_YORK_STORED_SELECTION_SQL, [500], {
      label: "docket_print_correction_selection",
      query_timeout_ms: NEW_YORK_STORED_SELECTION_TIMEOUT_MS,
    });
    expect(NEW_YORK_STORED_SELECTION_TIMEOUT_MS).toBeGreaterThan(8_000);
  });

  it("takes one parameter, the limit", () => {
    expect(NEW_YORK_STORED_SELECTION_SQL).toContain("limit $1");
    expect(NEW_YORK_STORED_SELECTION_SQL).not.toContain("$2");
  });
});
