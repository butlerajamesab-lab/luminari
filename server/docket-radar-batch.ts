// Bound the source-only radar enrichment without truncating returned bills.
export const DOCKET_RADAR_BATCH_SIZE = 50;
export const DOCKET_RADAR_REQUEST_BUDGET_MS = 5_000;
const POOL_RESERVE_MS = 1_000;
const MIN_QUERY_BUDGET_MS = 500;

export async function read_bounded_radar_rows<T>(
  ids: readonly number[],
  read: (batch: number[], query_budget_ms: number) => Promise<T[]>,
  clock: () => number = () => performance.now(),
): Promise<T[]> {
  const unique = [...new Set(ids)];
  const deadline = clock() + DOCKET_RADAR_REQUEST_BUDGET_MS;
  const rows: T[] = [];
  for (let offset = 0; offset < unique.length; offset += DOCKET_RADAR_BATCH_SIZE) {
    const budget = Math.floor(deadline - clock() - POOL_RESERVE_MS);
    if (budget < MIN_QUERY_BUDGET_MS) throw new Error("docket_radar_request_budget_exhausted");
    const batch = unique.slice(offset, offset + DOCKET_RADAR_BATCH_SIZE);
    // Sequential work only. The managed DB helper enforces server-side timeout.
    const batch_rows = await read(batch, budget);
    if (clock() >= deadline) throw new Error("docket_radar_request_budget_exhausted");
    rows.push(...batch_rows);
  }
  return rows;
}
