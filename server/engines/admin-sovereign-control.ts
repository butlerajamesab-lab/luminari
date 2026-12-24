/**
 * Admin Sovereign Control System
 * 
 * Full admin control over:
 * - Engine Manager: add/remove/reorder/enable/disable engines
 * - Stream Manager: add/edit/disable/adjust weights
 * - Schema Manager: view/inspect tables
 * - Migration Runner: execute/preview SQL
 * - System Logs: view change history
 * 
 * All changes require confirmation + logging + rollback support.
 */
import { db, pool } from "../db";
import { get_unified_ingestion_metrics } from "../unified-queries";
import { eq, desc, sql, and, asc } from "drizzle-orm";
import {
  engineRegistry,
  dataStreamRegistry,
} from "../../drizzle/schema";
import {
  get_admin_change_log_entry,
  list_admin_change_log,
  mark_admin_change_rolled_back,
  write_admin_change_log,
} from "./admin-change-log-store";
import { inspect_sovereign_table, list_sovereign_tables } from "./sovereign-schema-inspector";
import { error_kind } from "../_core/error-words";

// ─── Types ───
export type AdminActionType =
  | "engine_add" | "engine_remove" | "engine_reorder" | "engine_toggle"
  | "stream_add" | "stream_edit" | "stream_disable"
  | "signal_weight_change"
  | "schema_edit" | "migration_run" | "migration_rollback"
  | "config_change" | "system_setting";

interface LogEntry {
  adminId: string;
  adminName?: string;
  actionType: AdminActionType;
  targetSystem: string;
  targetId?: string;
  previousState?: any;
  newState?: any;
  description?: string;
  rollbackData?: any;
}

// ─── Change Logging ───

async function logChange(entry: LogEntry) {
  return write_admin_change_log({
    adminId: entry.adminId,
    adminName: entry.adminName,
    actionType: entry.actionType,
    targetSystem: entry.targetSystem,
    targetId: entry.targetId,
    previousState: entry.previousState,
    newState: entry.newState,
    description: entry.description,
    rollbackAvailable: !!entry.rollbackData,
    rollbackData: entry.rollbackData,
    timestamp: new Date(),
  });
}

export async function getChangeLog(limit = 50) {
  return list_admin_change_log(limit);
}

export async function rollbackChange(changeId: number, adminId: string, adminName?: string) {
  const change = await get_admin_change_log_entry(changeId);
  if (!change) throw new Error("Change not found");
  if (change.rolledBack) throw new Error("Change already rolled back");
  if (!change.rollbackAvailable) throw new Error("Rollback not available for this change");

  // Execute rollback based on action type
  const rollbackData = change.rollbackData as any;
  if (rollbackData?.sql) {
    await db.execute(sql.raw(rollbackData.sql));
  } else if (rollbackData?.restoreState && change.targetId) {
    // Restore previous state based on target system
    if (change.targetSystem === "engine_registry" && rollbackData.restoreState) {
      const prev = rollbackData.restoreState;
      await db.update(engineRegistry)
        .set({
          engineName: prev.engineName,
          enabled: prev.enabled,
          sortOrder: prev.sortOrder,
          configJson: prev.configJson,
          updatedAt: Date.now(),
        })
        .where(eq(engineRegistry.engineId, change.targetId));
    } else if (change.targetSystem === "data_stream_registry" && rollbackData.restoreState) {
      const prev = rollbackData.restoreState;
      await pool.query(
        `UPDATE data_stream_registry
         SET stream_name_dsr = COALESCE($2, stream_name_dsr),
             signal_weight_dsr = COALESCE($3, signal_weight_dsr),
             confidence_multiplier_dsr = COALESCE($4, confidence_multiplier_dsr),
             enabled_dsr = COALESCE($5, enabled_dsr),
             updated_at_dsr = $6
         WHERE stream_id_dsr = $1`,
        [
          change.targetId,
          prev.stream_name_dsr ?? prev.stream_name ?? null,
          prev.signal_weight_dsr ?? prev.signal_weight ?? null,
          prev.confidence_multiplier_dsr ?? prev.confidence_multiplier ?? null,
          prev.enabled_dsr ?? prev.enabled ?? null,
          Date.now(),
        ],
      );
    }
  }

  await mark_admin_change_rolled_back(changeId);

  // Log the rollback itself
  await logChange({
    adminId,
    adminName,
    actionType: change.actionType.includes("engine") ? "engine_toggle" : "config_change",
    targetSystem: change.targetSystem,
    targetId: change.targetId || undefined,
    description: `Rolled back change #${changeId}: ${change.description}`,
  });

  return { success: true };
}

// ─── Engine Manager ───

export async function listEngines() {
  return db.select().from(engineRegistry).orderBy(asc(engineRegistry.sortOrder));
}

export async function addEngine(
  input: { engineId: string; engineName: string; description?: string; category?: string; config?: Record<string, any>; version?: string },
  adminId: string,
  adminName?: string,
) {
  await db.insert(engineRegistry).values({
    engineId: input.engineId,
    engineName: input.engineName,
    description: input.description,
    category: input.category,
    configJson: input.config,
    version: input.version,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  await logChange({
    adminId, adminName,
    actionType: "engine_add",
    targetSystem: "engine_registry",
    targetId: input.engineId,
    newState: input,
    description: `Added engine: ${input.engineName}`,
    rollbackData: { sql: `DELETE FROM engine_registry WHERE engine_id_er = '${input.engineId}'` },
  });

  return { success: true };
}

export async function removeEngine(engineId: string, adminId: string, adminName?: string) {
  const [engine] = await db.select().from(engineRegistry).where(eq(engineRegistry.engineId, engineId));
  if (!engine) throw new Error("Engine not found");

  await db.delete(engineRegistry).where(eq(engineRegistry.engineId, engineId));

  await logChange({
    adminId, adminName,
    actionType: "engine_remove",
    targetSystem: "engine_registry",
    targetId: engineId,
    previousState: engine,
    description: `Removed engine: ${engine.engineName}`,
    rollbackData: {
      sql: `INSERT INTO engine_registry (engine_id_er, engine_name_er, description_er, category_er, enabled_er, sort_order_er, created_at_er, updated_at_er) VALUES ('${engine.engineId}', '${engine.engineName}', ${engine.description ? `'${engine.description}'` : 'NULL'}, ${engine.category ? `'${engine.category}'` : 'NULL'}, ${engine.enabled ? 1 : 0}, ${engine.sortOrder}, ${engine.createdAt}, ${Date.now()})`,
    },
  });

  return { success: true };
}

export async function toggleEngine(engineId: string, enabled: boolean, adminId: string, adminName?: string) {
  const [engine] = await db.select().from(engineRegistry).where(eq(engineRegistry.engineId, engineId));
  if (!engine) throw new Error("Engine not found");

  await db.update(engineRegistry)
    .set({ enabled, updatedAt: Date.now() })
    .where(eq(engineRegistry.engineId, engineId));

  await logChange({
    adminId, adminName,
    actionType: "engine_toggle",
    targetSystem: "engine_registry",
    targetId: engineId,
    previousState: { enabled: engine.enabled },
    newState: { enabled },
    description: `${enabled ? "Enabled" : "Disabled"} engine: ${engine.engineName}`,
    rollbackData: { restoreState: { enabled: engine.enabled, engineName: engine.engineName, sortOrder: engine.sortOrder, configJson: engine.configJson } },
  });

  return { success: true };
}

export async function reorderEngines(orderedIds: string[], adminId: string, adminName?: string) {
  const currentEngines = await listEngines();
  const previousOrder = currentEngines.map((e: any) => ({ engineId: e.engineId, sortOrder: e.sortOrder }));

  for (let i = 0; i < orderedIds.length; i++) {
    await db.update(engineRegistry)
      .set({ sortOrder: i, updatedAt: Date.now() })
      .where(eq(engineRegistry.engineId, orderedIds[i]));
  }

  await logChange({
    adminId, adminName,
    actionType: "engine_reorder",
    targetSystem: "engine_registry",
    previousState: previousOrder,
    newState: orderedIds.map((id, i) => ({ engineId: id, sortOrder: i })),
    description: `Reordered ${orderedIds.length} engines`,
  });

  return { success: true };
}

// ─── Stream Manager ───

export interface CanonicalStream {
  stream_id: string;
  stream_name: string;
  stream_type: string;
  source_url: string | null;
  update_frequency: string | null;
  signal_weight: number;
  confidence_multiplier: number;
  description: string | null;
  field_mapping: Record<string, string> | null;
  enabled: boolean;
  records_ingested: number;
  signals_generated: number;
  auto_disabled: boolean;
  consecutive_failures: number;
  last_error_type: string | null;
  last_error_message: string | null;
  created_at: number | null;
  updated_at: number | null;
}

function rowsFromResult<T>(result: any): T[] {
  return (Array.isArray(result) ? result[0] : result.rows) as T[];
}

export async function listStreams(): Promise<CanonicalStream[]> {
  const streams = await get_unified_ingestion_metrics();
  return streams.map((stream) => ({
    stream_id: stream.stream_id,
    stream_name: stream.stream_name,
    stream_type: stream.stream_type,
    source_url: stream.source_url,
    update_frequency: stream.update_frequency,
    signal_weight: stream.signal_weight,
    confidence_multiplier: stream.confidence_multiplier,
    description: stream.description,
    field_mapping: stream.field_mapping as Record<string, string> | null,
    enabled: stream.enabled,
    records_ingested: stream.records_ingested,
    signals_generated: stream.signals_generated,
    auto_disabled: stream.auto_disabled,
    consecutive_failures: stream.consecutive_failures,
    last_error_type: stream.last_error_type,
    last_error_message: stream.last_error_message,
    created_at: stream.created_at,
    updated_at: stream.updated_at,
  }));
}

export async function addStream(
  input: {
    stream_id: string; stream_name: string; stream_type: string;
    source_url?: string; update_frequency?: string;
    signal_weight?: number; confidence_multiplier?: number;
    description?: string; field_mapping?: Record<string, string>;
  },
  adminId: string,
  adminName?: string,
) {
  const now = Date.now();
  await pool.query(
    `INSERT INTO data_stream_registry (
      stream_id_dsr, stream_name_dsr, stream_type_dsr, source_url_dsr, update_freq_dsr,
      signal_weight_dsr, confidence_multiplier_dsr, description_dsr, field_mapping_dsr,
      enabled_dsr, records_ingested_dsr, signals_generated_dsr, created_at_dsr, updated_at_dsr
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,0,0,$10,$10)`,
    [
      input.stream_id,
      input.stream_name,
      input.stream_type,
      input.source_url ?? null,
      input.update_frequency ?? "daily",
      input.signal_weight ?? 100,
      input.confidence_multiplier ?? 100,
      input.description ?? null,
      input.field_mapping ? JSON.stringify(input.field_mapping) : null,
      now,
    ],
  );

  await logChange({
    adminId, adminName,
    actionType: "stream_add",
    targetSystem: "data_stream_registry",
    targetId: input.stream_id,
    newState: input,
    description: `Added stream: ${input.stream_name}`,
    rollbackData: { sql: `DELETE FROM data_stream_registry WHERE stream_id_dsr = '${input.stream_id.replace(/'/g, "''")}'` },
  });

  return { success: true };
}

export async function editStream(
  stream_id: string,
  updates: { stream_name?: string; signal_weight?: number; confidence_multiplier?: number; enabled?: boolean; description?: string; source_url?: string; update_frequency?: string },
  adminId: string,
  adminName?: string,
) {
  const previousRows = await pool.query(`SELECT * FROM data_stream_registry WHERE stream_id_dsr = $1 LIMIT 1`, [stream_id]);
  const previous = rowsFromResult<any>(previousRows)[0];
  if (!previous) throw new Error("Stream not found");

  const setClauses = ["updated_at_dsr = $1"];
  const values: unknown[] = [Date.now()];
  const add = (column: string, value: unknown) => {
    values.push(value);
    setClauses.push(`${column} = $${values.length}`);
  };
  if (updates.stream_name !== undefined) add("stream_name_dsr", updates.stream_name);
  if (updates.signal_weight !== undefined) add("signal_weight_dsr", updates.signal_weight);
  if (updates.confidence_multiplier !== undefined) add("confidence_multiplier_dsr", updates.confidence_multiplier);
  if (updates.enabled !== undefined) add("enabled_dsr", updates.enabled);
  if (updates.description !== undefined) add("description_dsr", updates.description);
  if (updates.source_url !== undefined) add("source_url_dsr", updates.source_url);
  if (updates.update_frequency !== undefined) add("update_freq_dsr", updates.update_frequency);
  values.push(stream_id);
  await pool.query(`UPDATE data_stream_registry SET ${setClauses.join(", ")} WHERE stream_id_dsr = $${values.length}`, values);

  await logChange({
    adminId, adminName,
    actionType: "stream_edit",
    targetSystem: "data_stream_registry",
    targetId: stream_id,
    previousState: previous,
    newState: updates,
    description: `Edited stream: ${previous.stream_name_dsr ?? stream_id}`,
    rollbackData: { restoreState: previous },
  });

  return { success: true };
}

export async function disableStream(stream_id: string, adminId: string, adminName?: string) {
  return editStream(stream_id, { enabled: false }, adminId, adminName);
}

// ─── Schema Manager ───

export async function listTables() {
  return list_sovereign_tables();
}

export async function inspectTable(tableName: string) {
  return inspect_sovereign_table(tableName);
}

// ─── Migration Runner ───

export async function previewSql(sqlStatement: string) {
  // Parse the SQL to determine what it does
  const normalized = sqlStatement.trim().toUpperCase();
  const isDestructive = normalized.startsWith("DROP") || normalized.startsWith("DELETE") || normalized.startsWith("TRUNCATE") || normalized.includes("ALTER TABLE");
  const isSelect = normalized.startsWith("SELECT") || normalized.startsWith("SHOW") || normalized.startsWith("DESCRIBE");

  return {
    sql: sqlStatement,
    isDestructive,
    isSelect,
    riskLevel: isDestructive ? "high" : isSelect ? "low" : "medium",
    warning: isDestructive ? "This is a destructive operation. Data may be permanently lost." : null,
  };
}

export async function executeSql(
  sqlStatement: string,
  adminId: string,
  adminName?: string,
): Promise<{ success: boolean; result: any; rowsAffected: number; audit_error?: string }> {
  const preview = await previewSql(sqlStatement);

  try {
    const result = await db.execute(sql.raw(sqlStatement));
    const rows = Array.isArray((result as any).rows)
      ? (result as any).rows
      : [];
    const rowsAffected = Number((result as any).rowCount ?? rows.length ?? 0);
    let audit_error: string | undefined;

    try {
      await logChange({
        adminId, adminName,
        actionType: preview.isDestructive ? "schema_edit" : "migration_run",
        targetSystem: "database",
        description: `Executed SQL: ${sqlStatement.substring(0, 200)}${sqlStatement.length > 200 ? "..." : ""}`,
        newState: { sql: sqlStatement, rowsAffected },
      });
    } catch (auditError: any) {
      audit_error = auditError?.message ?? String(auditError);
      console.error("[Admin Sovereign Control] SQL audit log failed:", error_kind(auditError));
    }

    return {
      success: true,
      result: preview.isSelect ? rows : { affectedRows: rowsAffected },
      rowsAffected,
      ...(audit_error ? { audit_error } : {}),
    };
  } catch (error: any) {
    return { success: false, result: { error: error.message }, rowsAffected: 0 };
  }
}

// ─── System Stats ───

export async function getSystemStats() {
  const tables = await listTables();
  const engines = await listEngines();
  const streams = await listStreams();
  const recentChanges = await getChangeLog(10);

  const totalRows = tables.reduce((sum, t) => sum + t.rowCount, 0);

  return {
    tableCount: tables.length,
    totalRows,
    engineCount: engines.length,
    enabledEngines: engines.filter((e: any) => e.enabled).length,
    streamCount: streams.length,
    enabledStreams: streams.filter(s => s.enabled).length,
    recentChangeCount: recentChanges.length,
    lastChangeAt: recentChanges.length > 0 ? Number(recentChanges[0].timestamp) : null,
  };
}
