import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type ReadOptions = { label: string; query_timeout_ms: number };
const reads = vi.hoisted(() => ({ calls: [] as { sql: string; params: unknown[]; options: ReadOptions }[], fail: false }));
const database = new PGlite();

vi.mock("../db", () => ({
  getPool: () => ({ query: (sql: string, params: unknown[]) => database.query(sql, params as any[]) }),
  query_with_diagnostics: async (sql: string, params: unknown[], options: ReadOptions) => {
    reads.calls.push({ sql, params, options });
    if (reads.fail) throw new Error("too slow");
    return database.query(sql, params as any[]);
  },
}));

type Service = typeof import("./current-discovery-facts");
let service: Service;

/** Title, body, category, code, raw place, phone, website, lane, id, status. All made up but the held-back id. */
const ENTRIES: (string | null)[][] = [
  ["Made-up food shelf", "Open Mondays.", "food", "WA", "WA", "206-555-0100", null, "registry_programs", "a", "Verified 2026"],
  ["Made-up rent help", "It pays up to $300 toward rent.", "housing", "WA", "Washington", null, "https://example.org", "registry_programs", "b", "not verified"],
  ["Made-up clinic", "Ask at the desk.", null, "OR", "OR", null, null, "nonprofit_registry", "c", null],
  ["Made-up office", "Walk in.", "", null, "unknown", null, null, "gov_offices", "d", null],
  ["Made-up warehouse", "Nothing about a place.", "storage", null, null, null, null, "registry_programs", "e", null],
  ["Georgia line", "Contact 555-0111.", "safety", "GA", "GA", "555-0111", null, "luminari_resource_entities", "1a76b05f-23b9-4aff-1b0f-20d9d84abc0a", null],
];

beforeAll(async () => {
  await database.exec(`
    create table v_lighthouse_did_you_know_candidates_v1 (
      fact_id text, fact_type text default 'resource_fact', title text, body text, category text,
      jurisdiction_code text, jurisdiction_raw text, phone text, website text,
      source_lane text, source_id text, verification_status text, metadata jsonb default '{}');
    create table gov_offices (office_id text, source_id text, source_hash8 text, provenance text, superseded_by text);
  `);
  for (const [index, entry] of ENTRIES.entries()) {
    await database.query(
      `insert into v_lighthouse_did_you_know_candidates_v1
        (fact_id,title,body,category,jurisdiction_code,jurisdiction_raw,phone,website,source_lane,source_id,verification_status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [`fact-${index}`, ...entry]);
  }
});

beforeEach(async () => {
  reads.calls = [];
  reads.fail = false;
  vi.resetModules();
  service = await import("./current-discovery-facts");
});

const titles = async (input: Parameters<Service["readCurrentDiscoveryFacts"]>[0]) =>
  (await service.readCurrentDiscoveryFacts(input)).items.map(item => (item as unknown as { title: string }).title).sort();

describe("a search in Discover", () => {
  it("shows a name a person can read, and never finds an entry by what the page doesn't show", async () => {
    await database.exec(`insert into v_lighthouse_did_you_know_candidates_v1 (fact_id,title,body,category,source_lane,source_id) values
      ('unreadable-1','made.up@office.example.org','Made-up help with papers.','papers','registry_programs','u1'),
      ('unreadable-2','Made-up desk','<w:tc>made-up code</w:tc>','papers','registry_programs','u2')`);
    try {
      expect(await titles({ query: "papers" })).toEqual(["Made-up desk", "Name not listed"]);
      for (const query of ["made.up@office", "w:tc", "made-up code"]) expect(await titles({ query }), query).toEqual([]);
    } finally {
      await database.exec("delete from v_lighthouse_did_you_know_candidates_v1 where fact_id like 'unreadable-%'");
    }
  });

  it("finds a typed word in the title, the text, the category or the source", async () => {
    expect(await titles({ query: "FOOD" })).toEqual(["Made-up food shelf"]);
    expect(await titles({ query: "up to $300" })).toEqual(["Made-up rent help"]);
    expect(await titles({ query: "nonprofit_reg" })).toEqual(["Made-up clinic"]);
  });

  it("looks at the state code only for one or two letters, which is all a code can match", async () => {
    expect(await titles({ query: "or" })).toContain("Made-up clinic");
    expect(reads.calls[0].sql).toContain("coalesce(jurisdiction_code,'') ilike");
    await titles({ query: "warehouse" });
    expect(reads.calls[1].sql).not.toContain("coalesce(jurisdiction_code,'') ilike");
  });

  it("filters by state and by category, and opens the entries that have no category", async () => {
    expect(await titles({ jurisdiction: "wa" })).toEqual(["Made-up food shelf", "Made-up rent help"]);
    expect(await titles({ category: "housing", jurisdiction: "WA" })).toEqual(["Made-up rent help"]);
    expect(await titles({ category: "uncategorized" })).toEqual(["Made-up clinic", "Made-up office"]);
  });

  it("is stopped inside the database before 10 seconds, whatever the person typed or chose", async () => {
    for (const input of [{ query: "rent" }, { category: "housing" }, { jurisdiction: "WA" }]) await titles(input);
    expect(reads.calls).toHaveLength(3);
    for (const { options } of reads.calls) {
      // server/queue-db-diagnostics.ts sets the limit in the database for these labels.
      expect(options.label).toMatch(/^canonical_core_/);
      expect(options.query_timeout_ms).toBeLessThan(10_000);
    }
  });

  it("fails when the database stops it, and never answers with an empty list", async () => {
    reads.fail = true;
    await expect(service.readCurrentDiscoveryFacts({ query: "rent" })).rejects.toThrow("too slow");
  });

  it("leaves out an entry whose phone isn't confirmed, in results and counts", async () => {
    expect(await titles({ query: "Georgia" })).toEqual([]);
    expect(await titles({})).toHaveLength(ENTRIES.length - 1);
    expect((await service.read_discovery_overview()).summary.total).toBe(ENTRIES.length - 1);
  });

  it("puts entries whose status begins with 'verified' first, and not the ones that say 'not verified'", async () => {
    const { items } = await service.readCurrentDiscoveryFacts({ jurisdiction: "WA" });
    expect(items.map(item => (item as any).display_priority)).toEqual([100, 70]);
    expect(reads.calls[0].sql).not.toContain("ilike '%verified%'");
  });
});

describe("what everyone sees on opening Discover", () => {
  it("is read once and shared, and a search is never shared", async () => {
    await Promise.all([titles({}), titles({}), titles({ query: "rent" }), titles({ query: "rent" })]);
    expect(reads.calls.map(call => call.options.label).sort()).toEqual([
      "canonical_core_discovery_opening_page", "canonical_core_discovery_search", "canonical_core_discovery_search",
    ]);
  });

  it("adds the counts up from one read", async () => {
    const overview = await service.read_discovery_overview();
    await service.read_discovery_overview();
    expect(reads.calls).toHaveLength(1);
    expect(overview.categories).toEqual([
      { category: "uncategorized", count: 2 }, { category: "food", count: 1 },
      { category: "housing", count: 1 }, { category: "storage", count: 1 },
    ]);
    expect(overview.summary).toEqual({
      total: 5, verified: 1, discovery_facts: 1, resource_listings: 4,
      with_phone: 1, with_website: 1, jurisdictions: 3, source_lanes: 3,
    });
  });

  it("gives the counts that the old separate reads gave", async () => {
    const { rows: [old] } = await database.query<Record<string, number>>(`
      select count(*)::int as total,
             count(distinct coalesce(jurisdiction_code,jurisdiction_raw))::int as jurisdictions,
             count(distinct source_lane)::int as source_lanes
        from v_lighthouse_did_you_know_candidates_v1
       where source_lane <> 'luminari_resource_entities'`);
    expect((await service.read_discovery_overview()).summary).toMatchObject(old);
  });
});
