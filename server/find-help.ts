import type { FindHelpProblemKey, FindHelpStepListResult } from "../shared/find-help";
import { CHECKED_STEP_LISTS, type StepListRecord } from "./config/checked-step-lists";

type LocalHelp = NonNullable<StepListRecord["local"]>[number];

/** One place's steps, without any sentence that names a date already past. */
function current_local_steps({ steps, contacts }: LocalHelp, today: string): string[] {
  const past_dates = contacts
    .flatMap(contact => contact.expires && contact.expires < today ? [contact.expires] : [])
    .map(date => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
      timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
    }));
  return steps
    .map(step => step.split(/(?<=\.) /).filter(sentence => !past_dates.some(date => sentence.includes(date))).join(" "))
    .filter(Boolean);
}

/** The checked step list for one problem in one place, or a plain "not checked". */
export function find_checked_step_list(
  problem: FindHelpProblemKey,
  state_code: string,
  today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }),
): FindHelpStepListResult {
  const record = CHECKED_STEP_LISTS[problem]?.find(item => item.state === state_code);
  if (!record) return { status: "not_checked" };
  const [main_contact] = record.contacts;
  const { plain, source, state_limit } = record.deadline;
  return {
    status: "checked",
    list: {
      office: {
        name: main_contact.serves ? `${main_contact.office} (${main_contact.serves})` : main_contact.office,
        phone: main_contact.phone,
        url: main_contact.web,
      },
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
      local: (record.local ?? []).map(place => ({
        place: place.place,
        applies_to: place.applies_to,
        steps: current_local_steps(place, today),
        pages: place.contacts.flatMap(({ office, web }) => web ? [{ office, url: web }] : []),
      })),
      steps: record.steps.map(step => ({
        step_number: Number(step.step),
        action: step.action_required,
        deadline: step.deadline,
        contact: step.agency___contact === "You" ? null : step.agency___contact,
        documents: step.documents_needed,
      })),
    },
  };
}
