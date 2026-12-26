import { PGlite } from "@electric-sql/pglite";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A pattern joins several people's cases. A member sees it through their own
 * case, in their own words. Only the admin sees whose names it joins.
 *
 * The accounts, cases and names are made up and live in an in-memory database.
 * The patterns are written by the real detectors and read through the real
 * router.
 */
const connection = vi.hoisted(() => ({ database: null as any }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: () => connection.database }));
vi.mock("./pg-config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pg-config")>(),
  create_database_pool: () => ({}),
  get_database_host_label: () => "made-up-patterns",
}));

/** Joining cases into patterns is off. These tests make patterns, to check who sees whose names, so it's on here. */
vi.mock("./case-to-pattern-pipeline", async (importOriginal) => ({
  ...await importOriginal<typeof import("./case-to-pattern-pipeline")>(),
  refuse_while_case_to_pattern_is_off: () => {},
}));

import * as schema from "../drizzle/schema";
import { adminProcedure } from "./_core/trpc";
import { evaluatePatternCandidates, storeCaseSignals, type ExtractedSignal } from "./case-pattern-bridge";
import { detectEntityRecurrence } from "./pattern-detection";
import { appRouter } from "./routers";

const FIRST_CASE = 1;
const SECOND_CASE = 2;
/** The same made-up landlord, as each person's case spells the name. */
const FIRST_SPELLING = "Quillfeather Rentals";
const SECOND_SPELLING = "QUILLFEATHER RENTALS OF ELM STREET";
/** Named only in the second case. */
const SECOND_CASE_ONLY = "Marrowgate Holdings";

const as = (id: number, role: "user" | "admin" = "user") => appRouter.createCaller({
  req: { headers: {} },
  res: {},
  auth: { auth_status: "authenticated_profile_resolved" },
  user: { id, role, name: `Made-up person ${id}`, login_method: "supabase" },
} as any) as any;
const first_owner = as(10);
const second_owner = as(30);
const bystander = as(40);
const admin = as(1, "admin");

function create_table(table: PgTable) {
  const { name, columns } = getTableConfig(table);
  return `create table ${name} (${columns.map((column) =>
    `"${column.name}" ${column.getSQLType()}${column.primary ? " primary key" : ""}`).join(", ")});`;
}

const signal = (entityName: string | undefined): ExtractedSignal => ({
  signalType: entityName ? "entity_involvement" : "claim_pattern",
  entityName,
  claimType: "withheld_deposit",
  jurisdiction: "WA",
  severity: "low",
  title: "Made-up signal",
  explanation: "Made-up signal",
  confidenceScore: 0.5,
  evidenceStrength: 0.5,
  damagesTotal: 0,
  sourceClaimIds: [],
  sourceEntityIds: [],
  sourceFindingIds: [],
  sourceSignalFlagIds: [],
});
async function add_signal(case_id: number, user_id: number, entityName?: string) {
  const [id] = await storeCaseSignals(case_id, user_id, [signal(entityName)]);
  return evaluatePatternCandidates([{ id, ...signal(entityName) }], case_id);
}

let database: PGlite;
beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  database = new PGlite();
  connection.database = drizzle(database);
  await database.exec(`
    create table cases (
      id integer primary key, user_id integer, name text, description text, status text,
      created_at bigint, updated_at bigint, domain text, container text, pipeline_type text, manual_lens_overrides text
    );
    insert into cases (id, user_id, name) values (1, 10, 'Made-up case A'), (2, 30, 'Made-up case B');
    create table case_collaborators (
      id serial primary key, case_id integer, user_id integer, case_collaborators_access_level_enum text,
      granted_by integer, granted_at bigint
    );
    create table case_identity_bridge (case_uuid uuid primary key, legacy_case_id integer);
    create table strategy_paths (id text primary key, case_id integer);
    insert into strategy_paths values ('1', 1), ('2', 2);
    create table entities (id integer primary key, case_id integer, name text, type text);
    insert into entities values
      (1, 1, '${FIRST_SPELLING}', 'organization'), (2, 2, '${SECOND_SPELLING}', 'organization');
    ${[
      schema.patterns, schema.patternTypes, schema.patternOccurrences, schema.patternRegistry,
      schema.caseSignals, schema.patternCandidates, schema.casePatternLinks,
      schema.patternEntityClusters, schema.patternConductClusters, schema.patternSystemicInferences,
      schema.patternGeographicHotspots, schema.patternAggregationRuns, schema.patternFeedbackLoop,
      schema.patternCaseLinks, schema.patternOutcomeAnalytics, schema.patternOutcomeDivergence,
      schema.patternTemporalTrends, schema.patternIndustryProfiles, schema.patternEvidenceCorrelations,
      schema.patternDefenseStrategies,
    ].map((table) => create_table(table as PgTable)).join("\n")}
    create unique index on pattern_occurrences (pattern_id, case_id, evidence_reference_id, evidence_reference_type);
    insert into pattern_types (id, pattern_type, description) values (1, 'entity_recurrence', 'Made-up type');
    insert into pattern_feedback_loop (id, strategy_path_id, feedback_type) values (1, 1, 'first'), (2, 2, 'second');
  `);
  const [{ id: cluster_id }] = await connection.database.insert(schema.patternEntityClusters)
    .values({ entityName: SECOND_SPELLING, entityType: "organization", aliases: [FIRST_SPELLING], caseIds: [1, 2], caseCount: 2, createdAt: 1, updatedAt: 1 })
    .returning({ id: schema.patternEntityClusters.id });
  await connection.database.insert(schema.patternSystemicInferences).values({
    inferenceType: "repeat_offender", description: `Entity "${SECOND_SPELLING}" appears in 2 cases`,
    entityClusterIds: [cluster_id], recommendedActions: [], createdAt: 1, updatedAt: 1,
  } as any);
  await connection.database.insert(schema.patternGeographicHotspots)
    .values({ jurisdiction: "WA", topEntities: [SECOND_SPELLING], createdAt: 1, updatedAt: 1 } as any);

  // The second person's case is read first, so its spelling is the one stored.
  await detectEntityRecurrence(FIRST_CASE, [1]);
  await database.exec(`update patterns set description = replace(description, '${FIRST_SPELLING}', '${SECOND_SPELLING}')`);

  // Two signals make a candidate named in the second case. The first case joins
  // it by claim type alone, and one more signal confirms it.
  await add_signal(SECOND_CASE, 30, SECOND_CASE_ONLY);
  await add_signal(SECOND_CASE, 30, SECOND_CASE_ONLY);
  await add_signal(FIRST_CASE, 10);
  await add_signal(SECOND_CASE, 30, SECOND_CASE_ONLY);
}, 60_000);
afterAll(() => database.close());
beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });

const NAMESPACES = ["patterns.", "patternEngine.", "patternRegistry.", "casePatternBridge."];
const admin_check = (adminProcedure as any)._def.middlewares.at(-1);
const lists = Object.entries((appRouter as any)._def.procedures as Record<string, any>).filter(([path, { _def }]) =>
  _def.type === "query" && NAMESPACES.some((namespace) => path.startsWith(namespace)));
const call = (caller: any, path: string, input: unknown = {}) =>
  path.split(".").reduce((target, key) => target[key], caller)(input) as Promise<any>;
/** Letters and digits only, so a name counts however it is cased or punctuated. */
const plain = (value: unknown) => JSON.stringify(value ?? null).toLowerCase().replace(/[^a-z0-9]/g, "");
const names_in = (answer: unknown) =>
  [SECOND_SPELLING, SECOND_CASE_ONLY].filter((name) => plain(answer).includes(plain(name)));

const ADMIN_LISTS = [
  "patternEngine.getEntityClusters",
  "patternEngine.getConductClusters",
  "patternEngine.getSystemicInferences",
  "patternEngine.getGeographicHotspots",
  "patternEngine.getAggregationRuns",
  "casePatternBridge.candidateDashboard",
];

describe("lists that join several people's cases", () => {
  it.each(ADMIN_LISTS)("%s opens for the admin and refuses a member", async (path) => {
    await expect(call(admin, path)).resolves.toBeDefined();
    await expect(call(first_owner, path)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("still give the admin the names", async () => {
    expect(names_in(await call(admin, "patternEngine.getEntityClusters"))).toEqual([SECOND_SPELLING]);
    expect(names_in(await call(admin, "patternEngine.getSystemicInferences"))).toEqual([SECOND_SPELLING]);
    expect(names_in(await call(admin, "casePatternBridge.candidateDashboard"))).toEqual([SECOND_CASE_ONLY]);
  });

  it("carry no such name in any pattern list a member can open", async () => {
    const open = lists.filter(([, { _def }]) => !_def.middlewares.includes(admin_check));
    const answers = await Promise.all(open.map(async ([path]) => {
      for (const input of [undefined, {}]) {
        const answer = await call(first_owner, path, input).catch(() => undefined);
        if (answer !== undefined) return [path, names_in(answer)] as const;
      }
      return [path, null] as const;
    }));
    const answered = answers.filter(([, names]) => names !== null);
    expect(answered.map(([path]) => path)).toEqual(expect.arrayContaining(["patterns.summary", "patternRegistry.dashboard"]));
    expect(answered.filter(([, names]) => names!.length > 0)).toEqual([]);
  });

  it("give a strategy path's feedback to the person whose case it is in", async () => {
    const feedback = "patternEngine.getFeedbackLoop";
    expect((await call(first_owner, feedback, { strategyPathId: 1 })).map((row: any) => row.feedbackType)).toEqual(["first"]);
    await expect(call(first_owner, feedback, { strategyPathId: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(call(first_owner, feedback, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await call(admin, feedback, {})).toHaveLength(2);
  });
});

describe("a person's own case", () => {
  it("still shows a recurring name, spelled the way that case spells it", async () => {
    for (const [owner, caseId, spelling] of [
      [first_owner, FIRST_CASE, FIRST_SPELLING],
      [second_owner, SECOND_CASE, SECOND_SPELLING],
    ] as const) {
      const description = `"${spelling}" appears across multiple cases.`;
      const found = await call(owner, "patterns.forCase", { caseId });
      expect(found).toMatchObject([{ description }]);
      expect(found[0]).not.toHaveProperty("signature");
      expect(await call(owner, "patterns.summary", undefined)).toMatchObject([{ description, caseCount: 1 }]);
    }
    expect(await call(bystander, "patterns.summary", undefined)).toEqual([]);
  });

  it("names a shared pattern only when that case holds the name", async () => {
    const [joined] = await call(first_owner, "casePatternBridge.getCasePatterns", { caseId: FIRST_CASE });
    expect(joined).toMatchObject({ entityName: null, patternName: "withheld_deposit — in WA", claimType: "withheld_deposit" });
    const [own] = await call(second_owner, "casePatternBridge.getCasePatterns", { caseId: SECOND_CASE });
    expect(own.entityName).toBe(SECOND_CASE_ONLY);
    expect(own.patternName).toContain(SECOND_CASE_ONLY);
  });

  it("puts a confirmed pattern in the shared registry without a name", async () => {
    const { rows } = await database.query<any>("select * from pattern_registry");
    expect(rows).toHaveLength(1);
    expect(rows[0].pattern_name).toBe("withheld_deposit — in WA");
    expect(names_in(rows)).toEqual([]);
    const { items } = await call(admin, "casePatternBridge.candidateDashboard");
    expect(items.find((item: any) => item.candidateId === rows[0].metadata.promotedFromCandidate)?.entityName).toBe(SECOND_CASE_ONLY);
  });
});
