/**
 * Remedy Feasibility Engine Service
 *
 * Compares a remedy strategy's stored requirements with a person's resources:
 * cost against budget, time needed against time available, attorney need,
 * prerequisites met and unmet, and the rule's risk flags.
 *
 * No scores (Alexander's rule: no confidence scores; if not sure, don't write
 * it). The old "evidence confidence score" input, the weighted 0-100
 * feasibility score, the viable / not-viable verdict, the "best option" pick
 * and the stored success-rate guess are removed.
 *
 * Functions:
 *   measure_remedy_fit(rule, resources)
 *   assessRemedyFeasibility(strategyType, resources)
 *   compareRemedyOptions(strategyTypes, resources)
 *   getRemedyFeasibilityDashboard()
 *   getAvailableStrategies()
 *   getStrategyDetail(strategyType)
 *   saveAssessmentResult(result)
 */

import { db } from "./db";
import { sql } from "drizzle-orm";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ResourceProfile {
  budget: number;
  timeAvailableDays: number;
  hasAttorney: boolean;
  prerequisitesMet: string[];
}

export interface remedy_fit {
  cost_needed: number;
  budget_covers_cost: boolean;
  time_needed_days: number;
  time_available_covers_need: boolean;
  attorney_required: boolean;
  has_attorney: boolean;
  prerequisites_met: string[];
}

export interface FeasibilityResult {
  strategyType: string;
  fit: remedy_fit;
  alternative_path: string | null;
  resourceRequirements: {
    estimatedCost: number;
    costRange: { low: number; high: number };
    estimatedTimeDays: number;
    timeRange: { low: number; high: number };
    attorneyRequired: boolean;
    proSePossible: boolean;
    filingFee: number;
    serviceRequired: string;
  };
  unmetPrerequisites: string[];
  riskFlags: string[];
  complexityLevel: string;
}

export interface ComparisonResult {
  strategies: FeasibilityResult[];
  cheapestOption: FeasibilityResult | null;
  fastestOption: FeasibilityResult | null;
  summary: string;
}

export interface RemedyFeasibilityDashboard {
  totalRules: number;
  strategiesByComplexity: Record<string, number>;
  avgCost: number;
  avgTimeDays: number;
  proSeCount: number;
  attorneyRequiredCount: number;
  recentAssessments: number;
}

// ─── Core Functions ──────────────────────────────────────────────────────────

function parse_rule_list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value.trim()) {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }
  return [];
}

/**
 * Plain comparison of a rule's requirements with the person's resources.
 * Every field is a stored number or a yes/no read straight from it.
 */
export function measure_remedy_fit(rule: any, resources: ResourceProfile): remedy_fit {
  const cost_needed = Number(rule.estimated_cost || 0) + Number(rule.filing_fee || 0);
  const time_needed_days = Number(rule.time_requirement_days || 0);
  const prerequisites = parse_rule_list(rule.prerequisites);
  return {
    cost_needed,
    budget_covers_cost: resources.budget >= cost_needed,
    time_needed_days,
    time_available_covers_need: resources.timeAvailableDays >= time_needed_days,
    attorney_required: Boolean(rule.attorney_required),
    has_attorney: resources.hasAttorney,
    prerequisites_met: prerequisites.filter((item) => resources.prerequisitesMet.includes(item)),
  };
}

/**
 * Assess feasibility for a specific strategy type.
 */
export async function assessRemedyFeasibility(
  strategyType: string,
  resources: ResourceProfile
): Promise<FeasibilityResult> {
  const [rows] = await db.execute(
    sql`SELECT * FROM remedy_feasibility_rules WHERE strategy_type = ${strategyType} LIMIT 1`
  );
  const rule = (rows as unknown as any[])[0];

  if (!rule) {
    return {
      strategyType,
      fit: measure_remedy_fit({}, resources),
      alternative_path: null,
      resourceRequirements: {
        estimatedCost: 0,
        costRange: { low: 0, high: 0 },
        estimatedTimeDays: 0,
        timeRange: { low: 0, high: 0 },
        attorneyRequired: false,
        proSePossible: false,
        filingFee: 0,
        serviceRequired: "unknown",
      },
      unmetPrerequisites: [],
      riskFlags: [],
      complexityLevel: "unknown",
    };
  }

  const fit = measure_remedy_fit(rule, resources);

  const prereqs: string[] = typeof rule.prerequisites === "string"
    ? JSON.parse(rule.prerequisites) : (rule.prerequisites || []);
  const unmetPrerequisites = prereqs.filter(p => !resources.prerequisitesMet.includes(p));

  const riskFlags: string[] = typeof rule.risk_flags === "string"
    ? JSON.parse(rule.risk_flags) : (rule.risk_flags || []);

  return {
    strategyType,
    fit,
    alternative_path: rule.alternative_path || null,
    resourceRequirements: {
      estimatedCost: Number(rule.estimated_cost || 0),
      costRange: { low: Number(rule.cost_range_low || 0), high: Number(rule.cost_range_high || 0) },
      estimatedTimeDays: Number(rule.time_requirement_days || 0),
      timeRange: { low: Number(rule.time_range_low || 0), high: Number(rule.time_range_high || 0) },
      attorneyRequired: Boolean(rule.attorney_required),
      proSePossible: Boolean(rule.pro_se_possible),
      filingFee: Number(rule.filing_fee || 0),
      serviceRequired: rule.service_required || "none",
    },
    unmetPrerequisites,
    riskFlags,
    complexityLevel: rule.complexity_level || "medium",
  };
}

/**
 * Compare multiple strategy options and rank them.
 */
export async function compareRemedyOptions(
  strategyTypes: string[],
  resources: ResourceProfile
): Promise<ComparisonResult> {
  const strategies: FeasibilityResult[] = [];

  for (const st of strategyTypes) {
    const result = await assessRemedyFeasibility(st, resources);
    strategies.push(result);
  }

  const cheapestOption = [...strategies].sort(
    (a, b) => a.resourceRequirements.estimatedCost - b.resourceRequirements.estimatedCost
  )[0] || null;

  const fastestOption = [...strategies].sort(
    (a, b) => a.resourceRequirements.estimatedTimeDays - b.resourceRequirements.estimatedTimeDays
  )[0] || null;

  const within_budget_and_time = strategies.filter(
    (strategy) => strategy.fit.budget_covers_cost && strategy.fit.time_available_covers_need,
  ).length;
  const summary = `${within_budget_and_time} of ${strategies.length} strategies fit within the budget and time given.`;

  return { strategies, cheapestOption, fastestOption, summary };
}

/**
 * Save an assessment result to the database.
 */
export async function saveAssessmentResult(
  caseId: string,
  result: FeasibilityResult
): Promise<number> {
  const [insertResult] = await db.execute(
    sql`INSERT INTO remedy_feasibility_results 
      (case_id, strategy_type, feasibility_score, recommended_alternative, resource_requirements, unmet_prerequisites, risk_flags, estimated_total_cost, estimated_time_days, attorney_needed)
      VALUES (${caseId}, ${result.strategyType}, null, ${result.alternative_path}, ${JSON.stringify(result.resourceRequirements)}, ${JSON.stringify(result.unmetPrerequisites)}, ${JSON.stringify(result.riskFlags)}, ${result.resourceRequirements.estimatedCost}, ${result.resourceRequirements.estimatedTimeDays}, ${result.resourceRequirements.attorneyRequired ? 1 : 0})`
  );
  return (insertResult as any).insertId;
}

/**
 * Dashboard: aggregate stats about remedy feasibility rules.
 */
export async function getRemedyFeasibilityDashboard(): Promise<RemedyFeasibilityDashboard> {
  const [countRows] = await db.execute(
    sql`SELECT COUNT(*) as cnt FROM remedy_feasibility_rules`
  );
  const totalRules = Number((countRows as unknown as any[])[0]?.cnt || 0);

  const [complexityRows] = await db.execute(
    sql`SELECT complexity_level, COUNT(*) as cnt FROM remedy_feasibility_rules GROUP BY complexity_level`
  );
  const strategiesByComplexity: Record<string, number> = {};
  for (const row of complexityRows as unknown as any[]) {
    strategiesByComplexity[row.complexity_level] = Number(row.cnt);
  }

  const [avgRows] = await db.execute(
    sql`SELECT AVG(estimated_cost) as avg_cost, AVG(time_requirement_days) as avg_time FROM remedy_feasibility_rules`
  );
  const avgCost = Math.round(Number((avgRows as unknown as any[])[0]?.avg_cost || 0));
  const avgTimeDays = Math.round(Number((avgRows as unknown as any[])[0]?.avg_time || 0));

  const [proSeRows] = await db.execute(
    sql`SELECT SUM(CASE WHEN pro_se_possible = 1 THEN 1 ELSE 0 END) as pro_se, SUM(CASE WHEN attorney_required = 1 THEN 1 ELSE 0 END) as atty FROM remedy_feasibility_rules`
  );
  const proSeCount = Number((proSeRows as unknown as any[])[0]?.pro_se || 0);
  const attorneyRequiredCount = Number((proSeRows as unknown as any[])[0]?.atty || 0);

  const [recentRows] = await db.execute(
    sql`SELECT COUNT(*) as cnt FROM remedy_feasibility_results`
  );
  const recentAssessments = Number((recentRows as unknown as any[])[0]?.cnt || 0);

  return {
    totalRules,
    strategiesByComplexity,
    avgCost,
    avgTimeDays,
    proSeCount,
    attorneyRequiredCount,
    recentAssessments,
  };
}

/**
 * Get all available strategy types.
 */
export async function getAvailableStrategies(): Promise<string[]> {
  const [rows] = await db.execute(
    sql`SELECT strategy_type FROM remedy_feasibility_rules ORDER BY strategy_type`
  );
  return (rows as unknown as any[]).map(r => r.strategy_type);
}

/**
 * Get detailed rule for a specific strategy type.
 */
export async function getStrategyDetail(strategyType: string): Promise<any | null> {
  const [rows] = await db.execute(
    sql`SELECT * FROM remedy_feasibility_rules WHERE strategy_type = ${strategyType} LIMIT 1`
  );
  const rule = (rows as unknown as any[])[0];
  if (!rule) return null;

  return {
    strategyType: rule.strategy_type,
    estimatedCost: Number(rule.estimated_cost),
    costRange: { low: Number(rule.cost_range_low), high: Number(rule.cost_range_high) },
    timeRequirementDays: Number(rule.time_requirement_days),
    timeRange: { low: Number(rule.time_range_low), high: Number(rule.time_range_high) },
    attorneyRequired: Boolean(rule.attorney_required),
    proSePossible: Boolean(rule.pro_se_possible),
    filingFee: Number(rule.filing_fee),
    serviceRequired: rule.service_required,
    complexityLevel: rule.complexity_level,
    alternativePath: rule.alternative_path,
    prerequisites: typeof rule.prerequisites === "string" ? JSON.parse(rule.prerequisites) : rule.prerequisites,
    riskFlags: typeof rule.risk_flags === "string" ? JSON.parse(rule.risk_flags) : rule.risk_flags,
  };
}
