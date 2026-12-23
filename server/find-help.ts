import type { FindHelpProblemKey, FindHelpStepListResult } from "../shared/find-help";
import { CHECKED_STEP_LISTS } from "./config/checked-step-lists";

/** The checked step list for one problem in one place, or a plain "not checked". */
export function find_checked_step_list(problem: FindHelpProblemKey, state_code: string): FindHelpStepListResult {
  const record = CHECKED_STEP_LISTS[problem]?.find(item => item.state === state_code);
  if (!record) return { status: "not_checked" };
  const [main_contact] = record.contacts;
  const { plain, source, state_limit } = record.deadline;
  return {
    status: "checked",
    list: {
      office: { name: main_contact.office, phone: main_contact.phone, url: main_contact.web },
      deadline: {
        text: plain,
        note: typeof source === "string"
          ? `${source}.`
          : state_limit === "NOT VERIFIED"
            ? "We haven't confirmed the time limit set by your state or territory. It may be shorter, so ask for the last day to file on your first call."
            : null,
        source_urls: typeof source === "string" ? [] : source,
      },
      checked_on: record.date_checked,
      source_urls: record.official_sources,
      steps: record.steps.map(step => ({
        step_number: Number(step.step),
        action: step.action_required,
        deadline: step.deadline,
        documents: step.documents_needed,
      })),
    },
  };
}
