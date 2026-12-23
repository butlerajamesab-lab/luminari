import type { CheckedStepList } from "../../shared/find-help";

/**
 * State step lists checked line by line at their official sources.
 *
 * Find Help shows a stored workflow_registry list only when it has an entry
 * here and the stored steps are still the ones that were checked. An entry can
 * correct single steps, or replace the whole list when the stored one answers
 * the wrong problem; the stored row stays as the source record. Remove an entry to take its list down.
 */
export interface StepListCheck {
  registry_id: string;
  /** computeHash of the stored steps at the time of the check. */
  stored_steps_hash: string;
  office: CheckedStepList["office"];
  deadline: CheckedStepList["deadline"];
  checked_on: string;
  sources: CheckedStepList["sources"];
  corrected_steps?: Record<number, Partial<Omit<CheckedStepList["steps"][number], "step_number">>>;
  replacement_steps?: CheckedStepList["steps"];
}

export const CHECKED_STEP_LISTS: readonly StepListCheck[] = [];
