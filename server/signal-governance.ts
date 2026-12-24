/**
 * Signal Governance Service
 * 
 * Implements the enhanced signal governance layer:
 * T1. No confidence score (Alexander's rule: no confidence scores; if not
 *     sure, don't write it). Every new signal goes to one review tier: a
 *     person reviews it before anything is escalated. The measured inputs
 *     (records, days covered, scope, corroboration) are logged as facts.
 * T2. Dataset provenance tracking
 * T3. Signal audit logging (generation steps, verification, factor breakdown)
 * T4. Escalation tier assignment
 * T5. Extended signal explanation templates
 * 
 * This layer governs interpretation, confidence scoring, and provenance tracking.
 * It does NOT modify the signal detection logic itself.
 * 
 * NOTE: Governance tables retain their declared SQL column names. Public
 * TypeScript return values are normalized to camelCase at this boundary.
 */

import { db } from "./db";
import { sql } from "drizzle-orm";
import { error_kind } from "./_core/error-words";

function rowsFromExecuteResult(result: unknown): any[] {
  const nativeRows = (result as { rows?: unknown })?.rows;
  if (Array.isArray(nativeRows)) return nativeRows;
  if (Array.isArray(result) && Array.isArray(result[0])) return result[0];
  return [];
}

// ─── Types ──────────────────────────────────────────────────────

export interface ConfidenceBreakdown {
  factorName: string;
  weight: number;
  rawScore: number;
  weightedScore: number;
  rationale: string;
}

export interface EscalationTier {
  tierName: string;
  minScore: number;
  maxScore: number;
  action: string;
  notifyRoles: string[];
  autoEscalate: boolean;
}

export interface ExtendedTemplate {
  templateId: string;
  signalType: string;
  templateText: string;
  severityLevel: string | null;
  confidenceRequired: number;
  verificationMethod: string | null;
  falsePositiveRisks: string | null;
}

export interface DetectedSignalInput {
  signalType: string;
  datasetId: string;
  ingestRunId?: number;
  title: string;
  explanation?: string;
  severityLevel: string;
  jurisdictionScope?: string;
  statisticalContext?: Record<string, unknown>;
  sourceRecordIds?: string[];
  // Scoring inputs
  sampleSize?: number;
  recordCount?: number;
  temporalSpan?: number; // in days
  geographicScope?: string;
  hasCorroboration?: boolean;
  dataQuality?: number; // 0-100
  // Gate enforcement: required linkage to sunam_gate_log
  gateLogId: number;
}

export interface GovernedSignal {
  signalId: string;
  signalType: string;
  datasetId: string;
  ingestRunId: number | null;
  title: string;
  explanation: string;
  /** Always null: signals are not scored. */
  confidenceScore: null;
  severityLevel: string;
  jurisdictionScope: string | null;
  statisticalContext: Record<string, unknown> | null;
  sourceRecordIds: string[] | null;
  extractionTimestamp: number;
  escalationTier: string;
  templateUsed: string | null;
}

// ─── T1. Review tier (no score) ─────────────────────────────────

/** The single tier every new signal gets: a person reviews it first. */
export const HUMAN_REVIEW_TIER: EscalationTier = {
  tierName: "human_review",
  minScore: 0,
  maxScore: 0,
  action: "A person reviews this signal before anything is escalated",
  notifyRoles: [],
  autoEscalate: false,
};

export interface signal_review_assignment {
  tier: EscalationTier;
  measured_facts: {
    records_analyzed: number | null;
    pattern_count: number | null;
    days_covered: number | null;
    geographic_scope: string | null;
    corroboration_recorded: boolean | null;
  };
}

/**
 * Replaces the old weighted 0-100 confidence score. Nothing is scored or
 * graded: the signal goes to human review, carrying the measured inputs as
 * plain facts.
 */
export function assign_signal_review(input: DetectedSignalInput): signal_review_assignment {
  return {
    tier: HUMAN_REVIEW_TIER,
    measured_facts: {
      records_analyzed: input.sampleSize ?? null,
      pattern_count: input.recordCount ?? null,
      days_covered: input.temporalSpan ?? null,
      geographic_scope: input.geographicScope ?? null,
      corroboration_recorded: input.hasCorroboration ?? null,
    },
  };
}

// ─── T2. Dataset Provenance ─────────────────────────────────────

export async function getProvenance(datasetId: string): Promise<Record<string, unknown> | null> {
  const rows = await db.execute(
    sql`SELECT * FROM dataset_provenance WHERE datasetId = ${datasetId} LIMIT 1`
  );
  const arr = (rows as any)[0];
  return arr.length > 0 ? arr[0] : null;
}

export async function updateProvenance(
  datasetId: string,
  updates: { lastFetched?: number; recordCount?: number; qualityScore?: number }
): Promise<void> {
  const setClauses: string[] = [];
  if (updates.lastFetched !== undefined) setClauses.push(`lastFetched = ${updates.lastFetched}`);
  if (updates.recordCount !== undefined) setClauses.push(`recordCount = ${updates.recordCount}`);
  if (updates.qualityScore !== undefined) setClauses.push(`qualityScore = ${updates.qualityScore}`);
  if (setClauses.length === 0) return;

  try {
    await db.execute(
      sql.raw(`UPDATE dataset_provenance SET ${setClauses.join(", ")} WHERE datasetId = '${datasetId}'`)
    );
  } catch (err) {
    console.error('[SignalGovernance] updateProvenance error (non-fatal):', error_kind(err));
  }
}

// ─── T3. Signal Storage & Audit Logging ─────────────────────────

function generateSignalId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "sig-";
  for (let i = 0; i < 12; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

/**
 * Store a governed signal in the detected_signals table and log the generation steps.
 * This is the main entry point for the governance layer.
 * 
 * Uses the actual DB column names (snake_case) for detected_signals and signal_generation_log.
 */
export async function storeGovernedSignal(
  input: DetectedSignalInput
): Promise<GovernedSignal> {
  // GATE ENFORCEMENT: reject any write without a valid gate_log linkage
  if (!input.gateLogId || typeof input.gateLogId !== 'number' || input.gateLogId <= 0) {
    throw new Error(
      `[GATE ENFORCEMENT] storeGovernedSignal rejected: gateLogId is required. ` +
      `Received: ${JSON.stringify(input.gateLogId)}. ` +
      `All writes to detected_signals must originate from a Sunam gate decision.`
    );
  }
  const signalId = generateSignalId();
  const now = Date.now();

  // T1. Review tier (no confidence score)
  const review = assign_signal_review(input);

  // T5. Find matching template
  const template = await findTemplate(input.signalType);
  const explanation = template
    ? renderTemplate(template.templateText, input)
    : (input.explanation || `${input.signalType} signal detected in dataset ${input.datasetId}`);

  // T4. Determine escalation tier
  const escalationTier = review.tier.tierName;

  // Store the signal — detected_signals has BOTH camelCase and snake_case columns (both NOT NULL)
  // We must populate both sets to avoid NOT NULL constraint violations
  await db.execute(sql`
    INSERT INTO detected_signals
      (signal_id, signal_type, dataset_id, detection_timestamp, confidence_score,
       source_record_ids, extraction_timestamp, jurisdiction_scope, severity_level,
       plain_language_explanation, escalation_status, created_at, updated_at,
       gate_decision_id,
       signalType, datasetId, confidenceScore, severity, title, explanation,
       jurisdiction, detectedAt, createdAt, sunam_status)
    VALUES
      (${signalId}, ${input.signalType}, ${input.datasetId}, ${now}, ${null},
       ${JSON.stringify(input.sourceRecordIds || [])}, ${now},
       ${input.jurisdictionScope || null}, ${input.severityLevel},
       ${explanation}, ${escalationTier}, ${now}, ${now},
       ${input.gateLogId},
       ${input.signalType}, ${input.datasetId || ''}, ${null}, ${input.severityLevel}, ${input.title}, ${explanation},
       ${input.jurisdictionScope || null}, ${now}, ${now}, ${'governed'})
  `);

  // T3. Log generation steps using actual DB column names
  await logGenerationStep(signalId, "measured_facts", template?.templateId || null, {
    measured_facts: review.measured_facts,
  }, "unverified", null);

  await logGenerationStep(signalId, "review_assignment", null, {
    assigned_tier: escalationTier,
    tier_action: review.tier.action,
  }, "unverified", null);

  if (template) {
    await logGenerationStep(signalId, "template_rendering", template.templateId, {
      signalType: input.signalType,
      datasetId: input.datasetId,
    }, "unverified", null);
  }

  // T2. Update provenance
  if (input.datasetId) {
    await updateProvenance(input.datasetId, { lastFetched: now });
  }

  return {
    signalId,
    signalType: input.signalType,
    datasetId: input.datasetId,
    ingestRunId: input.ingestRunId || null,
    title: input.title,
    explanation,
    confidenceScore: null,
    severityLevel: input.severityLevel,
    jurisdictionScope: input.jurisdictionScope || null,
    statisticalContext: input.statisticalContext || null,
    sourceRecordIds: input.sourceRecordIds || null,
    extractionTimestamp: now,
    escalationTier,
    templateUsed: template?.templateId || null,
  };
}

async function logGenerationStep(
  signalId: string,
  stepName: string,
  templateUsed: string | null,
  parameters: Record<string, unknown>,
  verificationResult: string,
  factorBreakdown: ConfidenceBreakdown[] | null
): Promise<void> {
  // template_id is INT in the DB, verification_results is JSON
  const templateIdInt = templateUsed ? parseInt(templateUsed, 10) || null : null;
  const verificationJson = JSON.stringify({ status: verificationResult });
  const factorsJson = factorBreakdown ? JSON.stringify(factorBreakdown) : null;
  const paramsJson = JSON.stringify(parameters);
  try {
    await db.execute(sql`
      INSERT INTO signal_generation_log
        (signalId, stepName, templateUsed, parameters, verificationResult, factorBreakdown, createdAt, timestamp)
      VALUES
        (${signalId}, ${stepName}, ${templateUsed || null}, ${paramsJson},
         ${verificationResult}, ${factorsJson}, ${Date.now()}, ${Date.now()})
    `);
  } catch (err) {
    console.error('[SignalGovernance] logGenerationStep error (non-fatal):', error_kind(err));
  }
}

// ─── T5. Extended Templates ─────────────────────────────────────

async function findTemplate(signalType: string): Promise<ExtendedTemplate | null> {
  try {
    const rows = await db.execute(
      sql`SELECT * FROM signal_explanations_extended
          WHERE signalType = ${signalType}
          LIMIT 1`
    );
    const arr = (rows as any)[0];
    if (!arr || arr.length === 0) return null;
    return parseTemplate(arr[0]);
  } catch (err) {
    console.error('[SignalGovernance] findTemplate error, returning null:', error_kind(err));
    return null;
  }
}

function parseTemplate(row: any): ExtendedTemplate {
  return {
    templateId: row.templateId,
    signalType: row.signalType,
    templateText: row.templateText,
    severityLevel: row.severityLevel || null,
    confidenceRequired: row.confidenceRequired || 0,
    verificationMethod: row.verificationMethod || null,
    falsePositiveRisks: typeof row.falsePositiveRisks === 'string' ? row.falsePositiveRisks : JSON.stringify(row.falsePositiveRisks || null),
  };
}

function renderTemplate(template: string, input: DetectedSignalInput): string {
  return template
    .replace(/\{signal_type\}/g, input.signalType)
    .replace(/\{dataset_id\}/g, input.datasetId)
    .replace(/\{severity\}/g, input.severityLevel)
    .replace(/\{jurisdiction\}/g, input.jurisdictionScope || "unknown")
    .replace(/\{title\}/g, input.title)
    .replace(/\{sample_size\}/g, String(input.sampleSize || "N/A"))
    .replace(/\{record_count\}/g, String(input.recordCount || "N/A"));
}

// ─── Dashboard Queries ──────────────────────────────────────────

export interface SignalDashboardEntry {
  signalId: string;
  signalType: string;
  datasetId: string;
  title: string;
  explanation: string | null;
  confidenceScore: number;
  severityLevel: string;
  jurisdictionScope: string | null;
  escalationTier: string | null;
  extractionTimestamp: number;
  sourceName: string | null;
  sourceJurisdiction: string | null;
}

/**
 * Query signals for the dashboard view, ranked by confidence score, severity, and timestamp.
 * Uses actual DB column names (snake_case).
 */
export async function getSignalDashboard(opts?: {
  datasetId?: string;
  severityLevel?: string;
  escalationTier?: string;
  minConfidence?: number;
  governedOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ signals: SignalDashboardEntry[]; total: number }> {
  const conditions: string[] = [];
  if (opts?.governedOnly) conditions.push(`ds.gate_decision_id IS NOT NULL`);
  if (opts?.datasetId) conditions.push(`COALESCE(ds.datasetId, ds.dataset_id) = '${opts.datasetId}'`);
  if (opts?.severityLevel) conditions.push(`COALESCE(ds.severity, ds.severity_level) = '${opts.severityLevel}'`);
  if (opts?.escalationTier) conditions.push(`ds.escalation_status = '${opts.escalationTier}'`);
  if (opts?.minConfidence) conditions.push(`COALESCE(ds.confidenceScore, ds.confidence_score) >= ${opts.minConfidence}`);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = opts?.limit || 50;
  const offset = opts?.offset || 0;

  const countRows = await db.execute(
    sql.raw(`SELECT COUNT(*) as cnt FROM detected_signals ds ${whereClause}`)
  );
  const total = (countRows as any)[0][0].cnt;

  const rows = await db.execute(
    sql.raw(`
      SELECT ds.id, ds.signal_id, ds.signalType, ds.datasetId,
             ds.title as signal_title,
             COALESCE(ds.plain_language_explanation, ds.explanation) as explanation,
             COALESCE(ds.confidenceScore, ds.confidence_score) as conf_score,
             COALESCE(ds.severity, ds.severity_level) as sev_level,
             COALESCE(ds.jurisdiction, ds.jurisdiction_scope) as juris_scope,
             ds.escalation_status as escalation_tier,
             COALESCE(ds.detectedAt, ds.extraction_timestamp) as detect_ts,
             ds.gate_decision_id, ds.sunam_status, ds.sunamScore,
             dp.sourceName as source_name, dp.jurisdiction as source_jurisdiction
      FROM detected_signals ds
      LEFT JOIN dataset_provenance dp ON ds.datasetId = dp.datasetId
      ${whereClause}
      ORDER BY conf_score DESC,
               CASE sev_level
                 WHEN 'critical' THEN 1
                 WHEN 'high' THEN 2
                 WHEN 'medium' THEN 3
                 WHEN 'low' THEN 4
                 ELSE 5
               END,
               detect_ts DESC
      LIMIT ${limit} OFFSET ${offset}
    `)
  );

  return {
    signals: (rows as any)[0].map((r: any) => ({
      signalId: r.signal_id || `ds-${r.id}`,
      signalType: r.signalType || r.signal_type,
      datasetId: r.datasetId || r.dataset_id,
      title: r.signal_title || r.signalType || r.signal_type,
      explanation: r.explanation,
      confidenceScore: Number(r.conf_score) || 0,
      severityLevel: r.sev_level || 'medium',
      jurisdictionScope: r.juris_scope,
      escalationTier: r.escalation_tier,
      extractionTimestamp: Number(r.detect_ts),
      sourceName: r.source_name,
      sourceJurisdiction: r.source_jurisdiction,
      gateDecisionId: r.gate_decision_id,
      sunamStatus: r.sunam_status,
      sunamScore: r.sunamScore ? Number(r.sunamScore) : null,
    })),
    total,
  };
}

/**
 * Get the audit trail for a specific signal.
 * Uses actual DB column names (snake_case).
 */
export async function getSignalAuditTrail(signalId: string): Promise<{
  signal: GovernedSignal | null;
  generationLog: Array<{
    stepName: string;
    templateUsed: string | null;
    parameters: Record<string, unknown>;
    verificationResult: string;
    factorBreakdown: ConfidenceBreakdown[] | null;
    createdAt: number;
  }>;
}> {
  const signalRows = await db.execute(
    sql`SELECT * FROM detected_signals WHERE signal_id = ${signalId} LIMIT 1`
  );
  const signalArr = (signalRows as any)[0];
  const signal = signalArr.length > 0 ? parseDetectedSignal(signalArr[0]) : null;

  const logRows = await db.execute(
    sql`SELECT * FROM signal_generation_log WHERE signal_id = ${signalId} ORDER BY created_at`
  );
  const generationLog = (logRows as any)[0].map((r: any) => ({
    stepName: r.generation_step,
    templateUsed: r.template_id ? String(r.template_id) : null,
    parameters: typeof r.input_parameters === "string" ? JSON.parse(r.input_parameters) : (r.input_parameters || {}),
    verificationResult: (() => {
      const vr = typeof r.verification_results === "string" ? JSON.parse(r.verification_results) : r.verification_results;
      return vr?.status || (typeof vr === "string" ? vr : "unknown");
    })(),
    factorBreakdown: r.confidence_factors
      ? (typeof r.confidence_factors === "string" ? JSON.parse(r.confidence_factors) : r.confidence_factors)
      : null,
    createdAt: Number(r.created_at),
  }));

  return { signal, generationLog };
}

/**
 * Count signals by the review status actually stored on them. New signals
 * all go to human review; any status written under the earlier score tiers
 * is still counted under its own name, so no stored assignment drops out.
 */
export async function getEscalationSummary(): Promise<Array<{
  tierName: string;
  action: string;
  signalCount: number;
  autoEscalate: boolean;
}>> {
  const result = await db.execute(
    sql`SELECT escalation_status, COUNT(*) as cnt FROM detected_signals
        WHERE escalation_status IS NOT NULL
        GROUP BY escalation_status`
  );
  const counts = new Map<string, number>();
  for (const row of rowsFromExecuteResult(result)) {
    counts.set(String(row.escalation_status), Number(row.cnt ?? 0));
  }

  const results = [{
    tierName: HUMAN_REVIEW_TIER.tierName,
    action: HUMAN_REVIEW_TIER.action,
    signalCount: counts.get(HUMAN_REVIEW_TIER.tierName) ?? 0,
    autoEscalate: HUMAN_REVIEW_TIER.autoEscalate,
  }];
  for (const [tierName, signalCount] of Array.from(counts.entries())) {
    if (tierName === HUMAN_REVIEW_TIER.tierName) continue;
    results.push({
      tierName,
      action: "Assigned under the earlier score tiers (no longer used for new signals)",
      signalCount,
      autoEscalate: false,
    });
  }

  return results;
}

function parseDetectedSignal(row: any): GovernedSignal {
  return {
    signalId: row.signal_id,
    signalType: row.signal_type,
    datasetId: row.dataset_id,
    ingestRunId: null,
    title: row.signal_type,
    explanation: row.plain_language_explanation || "",
    confidenceScore: row.confidence_score,
    severityLevel: row.severity_level,
    jurisdictionScope: row.jurisdiction_scope,
    statisticalContext: null,
    sourceRecordIds: typeof row.source_record_ids === "string"
      ? JSON.parse(row.source_record_ids) : (row.source_record_ids || null),
    extractionTimestamp: Number(row.extraction_timestamp),
    escalationTier: row.escalation_status,
    templateUsed: null,
  };
}


// ═══════════════════════════════════════════════════════════════════════
// GATE ENFORCEMENT: Single authorized UPDATE path for detected_signals
// ═══════════════════════════════════════════════════════════════════════

/**
 * Update a governed signal's metadata fields.
 * This is the ONLY authorized way to UPDATE detected_signals.
 * 
 * Allowed updates: confidence_score, percentage_change, escalation_status,
 * observed_value, updated_at.
 * 
 * Does NOT allow changing: signal_id, signal_type, dataset_id, gate_decision_id.
 */
export async function updateGovernedSignal(
  signalId: string,
  updates: {
    confidenceScore?: number;
    percentageChange?: number;
    escalationStatus?: string;
    observedValue?: number;
    reason: string; // audit trail: why this update is happening
  }
): Promise<void> {
  if (!signalId) {
    throw new Error("[GATE ENFORCEMENT] updateGovernedSignal: signalId is required");
  }

  const setClauses: string[] = [];
  const now = Date.now();

  if (updates.confidenceScore !== undefined) {
    setClauses.push(`confidence_score = ${updates.confidenceScore}`);
  }
  if (updates.percentageChange !== undefined) {
    setClauses.push(`percentage_change = ${updates.percentageChange}`);
  }
  if (updates.escalationStatus !== undefined) {
    setClauses.push(`escalation_status = '${updates.escalationStatus}'`);
  }
  if (updates.observedValue !== undefined) {
    setClauses.push(`observed_value = ${updates.observedValue}`);
  }
  setClauses.push(`updated_at = ${now}`);

  if (setClauses.length <= 1) {
    // Only updated_at — nothing meaningful to change
    return;
  }

  await db.execute(sql.raw(
    `UPDATE detected_signals SET ${setClauses.join(", ")} WHERE signal_id = '${signalId}'`
  ));

  // Audit log
  console.log(
    `[GATE ENFORCEMENT] updateGovernedSignal: ${signalId} updated. ` +
    `Reason: ${updates.reason}. Fields: ${setClauses.join(", ")}`
  );
}

/**
 * Bulk update percentage_change for signals with expected values.
 * This is the ONLY authorized bulk UPDATE path for detected_signals.
 */
export async function bulkUpdatePercentageChange(): Promise<number> {
  const [result] = await db.execute(sql`
    UPDATE detected_signals
    SET percentage_change = CASE
      WHEN expected_value IS NOT NULL AND expected_value != 0
      THEN ROUND(((observed_value - expected_value) / expected_value) * 100, 2)
      ELSE percentage_change
    END,
    updated_at = ${Date.now()}
    WHERE expected_value IS NOT NULL AND expected_value != 0
  `);
  const affected = (result as any)?.affectedRows || 0;
  console.log(`[GATE ENFORCEMENT] bulkUpdatePercentageChange: ${affected} signals updated`);
  return affected;
}
