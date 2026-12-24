/**
 * Sunam Service Layer Tool Dispatcher
 *
 * Routes Sunam service tool calls to backend services
 * No direct SQL - all operations through service layer
 */

import * as registryService from "../services/registryService";
import * as caseService from "../services/caseService";
import * as matchingService from "../services/matchingService";
import * as luminari_context_service from "../services/luminariContextService";
import * as civicObjectService from "../services/civic-object-service";
import { get_unified_signals } from "../unified-queries";
import { case_context_input, case_action_context_input } from "../case-context-boundary";
import { error_kind } from "../_core/error-words";

export interface DispatchResult {
  success: boolean;
  result?: any;
  error?: string;
}

/**
 * Dispatch a service layer tool call
 */
export async function dispatchServiceTool(
  toolName: string,
  args: Record<string, any>,
  authenticated_user_id?: number
): Promise<DispatchResult> {
  try {
    const legacy_case_tools = ["get_case", "get_case_timeline", "get_case_notes", "record_validation", "record_reconciliation", "record_case_action", "add_case_note", "update_case_status"];
    if (legacy_case_tools.includes(toolName)) {
      if (!Number.isSafeInteger(authenticated_user_id) || authenticated_user_id! <= 0) return { success: false, error: "Authenticated case owner required" };
      if (!await caseService.verifyCaseOwnership(args.case_id, authenticated_user_id!)) return { success: false, error: "Case not found or access denied" };
    }
    switch (toolName) {
      // ── Case Context (Read) ──
      case "get_case_context": {
        const input = case_context_input.parse(args);
        const context = await luminari_context_service.get_case_context(input.case_id, authenticated_user_id!);
        return { success: true, result: context };
      }

      case "get_case_action_context": {
        const input = case_action_context_input.parse(args);
        const context = await luminari_context_service.get_case_action_context({
          ...input,
          user_id: authenticated_user_id!,
        });
        return { success: true, result: context };
      }

      // ── Case Data (Read) ──
      case "get_case": {
        const caseData = await caseService.getCaseById(args.case_id);
        if (!caseData) {
          return { success: false, error: `Case ${args.case_id} not found` };
        }
        const context = await matchingService.getCaseWithContext(args.case_id);
        return { success: true, result: context };
      }

      // ── Case Timeline (Read) ──
      case "get_case_timeline": {
        const timeline = await caseService.getCaseTimeline(args.case_id);
        return { success: true, result: timeline };
      }

      // ── Case Notes (Read) ──
      case "get_case_notes": {
        const notes = await caseService.getCaseNotes(args.case_id);
        return { success: true, result: notes };
      }

      // ── Registry Data (Read) ──
      case "get_jurisdiction": {
        const jurisdiction = await registryService.getJurisdictionById(
          args.jurisdiction_id
        );
        if (!jurisdiction) {
          return {
            success: false,
            error: `Jurisdiction ${args.jurisdiction_id} not found`,
          };
        }
        return { success: true, result: jurisdiction };
      }

      case "get_workflows": {
        const workflows = await registryService.getWorkflows(
          args.jurisdiction_id
        );
        return { success: true, result: workflows };
      }

      case "get_programs": {
        const programs = await registryService.getPrograms(
          args.jurisdiction_id
        );
        return { success: true, result: programs };
      }

      case "get_entities": {
        const mode = String(args.mode ?? "registry");

        if (mode === "civic_state") {
          const snapshot = await civicObjectService.getCivicObjectState();
          return { success: true, result: snapshot };
        }

        if (mode === "civic_search") {
          const result = await civicObjectService.searchCivicObjects({
            query: args.query,
            jurisdiction: args.jurisdiction,
            objectClasses: args.object_classes,
            readyOnly: args.ready_only,
            limit: args.limit,
            offset: args.offset,
          });
          return { success: true, result };
        }

        if (args.jurisdiction_id == null) {
          return {
            success: false,
            error: "get_entities mode=registry requires jurisdiction_id; use mode=civic_state or mode=civic_search for the whole-corpus substrate",
          };
        }

        const entities = await registryService.getEntities(
          args.jurisdiction_id
        );
        return { success: true, result: entities };
      }

      case "get_signals": {
        const signals = await get_unified_signals({
          stream_id: args.stream_id,
          status: args.status,
          severity: args.severity,
          limit: args.limit ?? 50,
        });
        return { success: true, result: { signals, total: signals.length } };
      }

      // Explicit aliases are retained for non-LLM/internal callers. Sunam's restricted
      // visible contract uses the backward-compatible get_entities modes above.
      case "get_civic_object_state": {
        const snapshot = await civicObjectService.getCivicObjectState();
        return { success: true, result: snapshot };
      }

      case "search_civic_objects": {
        const result = await civicObjectService.searchCivicObjects({
          query: args.query,
          jurisdiction: args.jurisdiction,
          objectClasses: args.object_classes,
          readyOnly: args.ready_only,
          limit: args.limit,
          offset: args.offset,
        });
        return { success: true, result };
      }

      // ── Validation (Write) ──
      case "record_validation": {
        await luminari_context_service.recordValidationResult(args.case_id, {
          validation_type: args.validation_type,
          result: args.result,
          confidence_score: args.confidence_score,
          notes: args.notes,
        });
        return {
          success: true,
          result: {
            case_id: args.case_id,
            validation_type: args.validation_type,
            result: args.result,
            recorded_at: Date.now(),
          },
        };
      }

      // ── Reconciliation (Write) ──
      case "record_reconciliation": {
        await luminari_context_service.recordReconciliation(args.case_id, {
          run_id: args.run_id,
          total_rows: args.total_rows,
          discrepancy_count: args.discrepancy_count,
          status: args.status,
          notes: args.notes,
        });
        return {
          success: true,
          result: {
            case_id: args.case_id,
            run_id: args.run_id,
            status: args.status,
            recorded_at: Date.now(),
          },
        };
      }

      // ── Case Actions (Write) ──
      case "record_case_action": {
        await caseService.recordCaseAction(args.case_id, args.action_type, {
          ...args.details,
          executed_by: "Sunam",
        });
        return {
          success: true,
          result: {
            case_id: args.case_id,
            action_type: args.action_type,
            recorded_at: Date.now(),
          },
        };
      }

      case "add_case_note": {
        await caseService.addCaseNote(args.case_id, args.note);
        return {
          success: true,
          result: {
            case_id: args.case_id,
            note_added: true,
            recorded_at: Date.now(),
          },
        };
      }

      case "update_case_status": {
        await caseService.updateCaseStatus(args.case_id, args.status);
        return {
          success: true,
          result: {
            case_id: args.case_id,
            status: args.status,
            updated_at: Date.now(),
          },
        };
      }

      // ── System State (Read) ──
      case "get_system_state": {
        const civic_object_state = await civicObjectService.getCivicObjectState();
        return {
          success: true,
          result: {
            timestamp: Date.now(),
            sunam_connected: true,
            service_layer_active: true,
            sql_access_disabled: true,
            civic_object_state,
          },
        };
      }

      default:
        return {
          success: false,
          error: `Unknown service tool: ${toolName}`,
        };
    }
  } catch (err: any) {
    console.error(`[Sunam Service Tool] Error in ${toolName}:`, error_kind(err));
    return {
      success: false,
      error: err.message || `Failed to execute ${toolName}`,
    };
  }
}
