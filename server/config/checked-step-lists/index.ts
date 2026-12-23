import type { FindHelpProblemKey } from "../../../shared/find-help";
import benefits_denial from "./benefits-denial.json";
import elder_abuse from "./elder-abuse.json";
import employment_discrimination from "./employment-discrimination.json";
import housing_violation from "./housing-violation.json";
import insurance_denial from "./insurance-denial.json";
import wage_theft from "./wage-theft.json";

interface StepListContact {
  role: string;
  office: string;
  phone: string | null;
  web: string | null;
  status: string;
  source: string | null;
  /** The people or area this office helps, when it is not the whole state. */
  serves?: string;
  /** Last day a date printed in the steps still holds, as YYYY-MM-DD. */
  expires?: string;
}

/**
 * State step lists written by the guide library review from pages read at
 * their official source, one record per state. They replace the stored
 * workflow_registry lists, whose contacts and time limits were often wrong;
 * those rows stay as they are and Find Help never reads them.
 */
export interface StepListRecord {
  /** The workflow_registry list it replaces; null where none was stored. */
  id: string | null;
  problem: string;
  state: string;
  date_checked: string;
  deadline: { plain: string; source: string | string[]; state_limit?: string };
  steps: Array<{
    step: string;
    deadline: string;
    action_required: string;
    agency___contact: string;
    documents_needed: string;
  }>;
  contacts: StepListContact[];
  /** Extra help in one county or city, shown with the state's own list. */
  local?: Array<{ place: string; applies_to: string; steps: string[]; contacts: StepListContact[] }>;
  official_sources: string[];
  /** State facts nobody has confirmed yet, in words a person can read. */
  not_verified?: string[];
}

export const CHECKED_STEP_LISTS: Partial<Record<FindHelpProblemKey, readonly StepListRecord[]>> = {
  benefits_denial,
  elder_abuse,
  employment_discrimination,
  housing_violation,
  insurance_denial,
  wage_theft,
};
