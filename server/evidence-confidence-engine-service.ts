/**
 * Evidence checklist service (formerly the Evidence Confidence Engine).
 *
 * Alexander's rule: no confidence scores; if not sure, don't write it.
 * The old engine summed made-up weights into a 0-100 "confidence score",
 * graded it high/medium/low, and used that number to pick a legal path
 * (federal court / agency / evidence gathering) and a remedy grade
 * (STRONG / MODERATE / WEAK). All of that is removed.
 *
 * What remains is a plain comparison against the claim type's rule in
 * evidence_confidence_rules: which required, supporting and alternative
 * evidence is present or missing, and which items were marked as
 * contradicted or as uncorroborated first-party statements.
 */

import { db } from "./db";
import { sql } from "drizzle-orm";

export interface EvidenceItem {
  type: string;
  description?: string;
  source?: "first_party" | "third_party" | "government" | "employer" | "other";
  has_contradictions?: boolean;
  corroborated?: boolean;
}

export interface evidence_checklist {
  claim_type: string;
  rule_found: boolean;
  required_present: string[];
  required_missing: string[];
  supporting_present: string[];
  supporting_missing: string[];
  alternatives_present: string[];
  contradicted_items: string[];
  uncorroborated_first_party_items: string[];
}

export interface EvidenceConfidenceDashboard {
  totalRules: number;
  claimTypesByDomain: Record<string, number>;
  recentAnalyses: number;
}

function parse_list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value.trim()) {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }
  return [];
}

/** Pure comparison of the evidence given against one rule row. */
export function compare_evidence_to_rule(
  claim_type: string,
  rule: { required_evidence?: unknown; supporting_evidence?: unknown; alternative_evidence?: unknown } | null | undefined,
  evidence_present: EvidenceItem[],
): evidence_checklist {
  const present_types = new Set(evidence_present.map((item) => item.type));
  const required = rule ? parse_list(rule.required_evidence) : [];
  const supporting = rule ? parse_list(rule.supporting_evidence) : [];
  const alternatives = rule ? parse_list(rule.alternative_evidence) : [];
  return {
    claim_type,
    rule_found: Boolean(rule),
    required_present: required.filter((item) => present_types.has(item)),
    required_missing: required.filter((item) => !present_types.has(item)),
    supporting_present: supporting.filter((item) => present_types.has(item)),
    supporting_missing: supporting.filter((item) => !present_types.has(item)),
    alternatives_present: alternatives.filter((item) => present_types.has(item)),
    contradicted_items: evidence_present.filter((item) => item.has_contradictions).map((item) => item.type),
    uncorroborated_first_party_items: evidence_present
      .filter((item) => item.source === "first_party" && !item.corroborated)
      .map((item) => item.type),
  };
}

export async function check_evidence_against_rule(
  claim_type: string,
  evidence_present: EvidenceItem[],
): Promise<evidence_checklist> {
  const [rows] = await db.execute(
    sql`SELECT required_evidence, supporting_evidence, alternative_evidence FROM evidence_confidence_rules WHERE claim_type = ${claim_type} LIMIT 1`
  );
  const rule = (rows as unknown as any[])[0];
  return compare_evidence_to_rule(claim_type, rule, evidence_present);
}

// Dashboard: aggregate stats
export async function getEvidenceConfidenceDashboard(): Promise<EvidenceConfidenceDashboard> {
  const [countRows] = await db.execute(
    sql`SELECT COUNT(*) as cnt FROM evidence_confidence_rules`
  );
  const totalRules = Number((countRows as unknown as any[])[0]?.cnt || 0);

  // Group by domain prefix (claim_type often has domain prefix like employment_, housing_)
  const [domainRows] = await db.execute(
    sql`SELECT 
      CASE 
        WHEN claim_type LIKE 'employment%' OR claim_type LIKE 'wage%' OR claim_type LIKE 'wrongful%' OR claim_type LIKE 'retaliation%' OR claim_type LIKE 'workplace%' THEN 'employment'
        WHEN claim_type LIKE 'housing%' OR claim_type LIKE 'fair_housing%' OR claim_type LIKE 'tenant%' OR claim_type LIKE 'landlord%' OR claim_type LIKE 'rental%' THEN 'housing'
        WHEN claim_type LIKE 'benefit%' OR claim_type LIKE 'medicaid%' OR claim_type LIKE 'ssdi%' OR claim_type LIKE 'ssi%' OR claim_type LIKE 'snap%' OR claim_type LIKE 'tanf%' OR claim_type LIKE 'unemployment%' THEN 'benefits'
        WHEN claim_type LIKE 'civil%' OR claim_type LIKE 'disability%' OR claim_type LIKE 'ada%' OR claim_type LIKE 'voting%' OR claim_type LIKE 'police%' THEN 'civil_rights'
        ELSE 'other'
      END as domain,
      COUNT(*) as cnt
    FROM evidence_confidence_rules
    GROUP BY 1`
  );
  const claimTypesByDomain: Record<string, number> = {};
  for (const row of domainRows as unknown as any[]) {
    claimTypesByDomain[row.domain] = Number(row.cnt);
  }

  return { totalRules, claimTypesByDomain, recentAnalyses: 0 };
}

// Get all available claim types
export async function getAvailableClaimTypes(): Promise<string[]> {
  const [rows] = await db.execute(
    sql`SELECT claim_type FROM evidence_confidence_rules ORDER BY claim_type`
  );
  return (rows as unknown as any[]).map(r => r.claim_type);
}

// Get rule detail for a specific claim type
export async function getEvidenceRuleDetail(claimType: string): Promise<any | null> {
  const [rows] = await db.execute(
    sql`SELECT * FROM evidence_confidence_rules WHERE claim_type = ${claimType} LIMIT 1`
  );
  const rule = (rows as unknown as any[])[0];
  if (!rule) return null;

  return {
    claimType: rule.claim_type,
    requiredEvidence: typeof rule.required_evidence === "string" ? JSON.parse(rule.required_evidence) : rule.required_evidence,
    supportingEvidence: rule.supporting_evidence ? (typeof rule.supporting_evidence === "string" ? JSON.parse(rule.supporting_evidence) : rule.supporting_evidence) : [],
    alternativeEvidence: rule.alternative_evidence ? (typeof rule.alternative_evidence === "string" ? JSON.parse(rule.alternative_evidence) : rule.alternative_evidence) : [],
  };
}
