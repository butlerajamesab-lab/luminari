import type { FindHelpProblemKey, FindHelpStepListResult } from "../shared/find-help";
import { CHECKED_STEP_LISTS, type StepListCheck } from "./config/checked-step-lists";
import {
  SOURCE_WORKFLOW_QUERY,
  connectSourceWorkflows,
  type SourceWorkflowRow,
} from "./engines/intake-spine/source-workflow-registry";
import { computeHash } from "./engines/intake-spine/utils";

type query_pool = { query: (text: string, values: unknown[]) => Promise<{ rows: any[] }> };

const ONE_SOURCE_WORKFLOW_QUERY = `select * from (${SOURCE_WORKFLOW_QUERY}) source_workflow where source_workflow.uuid = any($1::text[])`;

/**
 * The checked step list for one problem in one state. A list with no check, or
 * whose stored steps changed since the check, is reported as not checked and
 * its text is never returned.
 */
export async function find_checked_step_list(
  pool: query_pool,
  problem: FindHelpProblemKey,
  state_code: string,
  checks: readonly StepListCheck[] = CHECKED_STEP_LISTS,
): Promise<FindHelpStepListResult> {
  if (checks.length === 0) return { status: "not_checked" };
  const { rows } = await pool.query(ONE_SOURCE_WORKFLOW_QUERY, [checks.map(check => check.registry_id)]);
  const { workflows } = connectSourceWorkflows(rows as SourceWorkflowRow[]);
  const workflow = workflows.find(item => item.jurisdiction === state_code && item.issue_types.includes(problem));
  if (!workflow) return { status: "not_checked" };
  const check = checks.find(item => item.registry_id === workflow.registry_id)!;
  if (computeHash(workflow.steps) !== check.stored_steps_hash) {
    console.warn("[FIND_HELP] step_list_changed_since_check", { registry_id: check.registry_id });
    return { status: "not_checked" };
  }
  return {
    status: "checked",
    list: {
      office: check.office,
      deadline: check.deadline,
      checked_on: check.checked_on,
      sources: check.sources,
      steps: check.replacement_steps ?? workflow.steps.map(step => ({
        step_number: step.step_number,
        action: step.action,
        office: step.owner,
        deadline: step.due_rule,
        documents: step.required_document,
        ...check.corrected_steps?.[step.step_number],
      })),
    },
  };
}
