import type { CheckedOffices, FindHelpProblemKey, FindHelpStepListResult, StepListOffice } from "../shared/find-help";
import { CHECKED_STEP_LISTS, type StepListRecord } from "./config/checked-step-lists";

type StepListContact = StepListRecord["contacts"][number];

/** Contacts that are the same in every state, so they say nothing about this one. */
const NATIONAL_ROLES = new Set([
  "backup", "discrimination_federal", "federal_agency", "federal_wage_office", "health_care_fraud_hotline",
  "housing_counselor", "legal_aid_finder", "local_help", "medicare", "social_security",
]);
/** Records of a fact or a closure, not an office to contact. */
const FACT_ROLES = new Set(["legal_aid_closed", "state_time_limit"]);

function to_office({ office, serves, phone, web }: StepListContact): StepListOffice {
  return { name: serves ? `${office} (${serves})` : office, phone, url: web };
}

function long_date(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
  });
}

const today_pacific = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

/** An office to call, saying so while it is closed. */
function open_or_closed(record: StepListRecord, contact: StepListContact, today: string): StepListOffice {
  const office = to_office(contact);
  const closure = record.contacts.find(({ role, office: closed_office, expires }) =>
    role === "legal_aid_closed" && closed_office === contact.office && expires && today < expires);
  return closure?.expires ? { ...office, name: `${office.name} (closed until ${long_date(closure.expires)})` } : office;
}

/** "NOT VERIFIED", "VERIFIED", or the state's rule followed by its law and when it was read. */
function confirmed_limit(state_limit: string | undefined): { confirmed: boolean; rule: string | null } {
  const rule = state_limit && /^(.+\.) \((.+), read \d{4}-\d{2}-\d{2}, copy .+\)$/.exec(state_limit);
  return { confirmed: state_limit === "VERIFIED" || Boolean(rule), rule: rule ? `${rule[1]} (${rule[2]})` : null };
}

/** The text without any sentence whose date is over. "Closed until" a date is over that same day. */
function drop_past_dates(text: string, contacts: StepListContact[], today: string): string {
  const over = contacts.flatMap(({ expires }) => {
    if (!expires || expires > today) return [];
    return [expires < today ? long_date(expires) : `until ${long_date(expires)}`];
  });
  if (over.length === 0) return text;
  return text
    .split("\n")
    .map(line => line.split(/(?<=\.) /).filter(sentence => !over.some(words => sentence.includes(words))).join(" "))
    .filter(Boolean)
    .join("\n");
}

/** A record's steps without notices whose date is over. Find Help and the case review both use it. */
export function current_steps(record: StepListRecord, today = today_pacific()): StepListRecord["steps"] {
  return record.steps.map(step => ({ ...step, action_required: drop_past_dates(step.action_required, record.contacts, today) }));
}

/** What this place's list still lacks, so the page never passes it off as complete. */
function not_confirmed_facts(record: StepListRecord): string[] {
  if (record.not_verified) return record.not_verified;
  return [
    ...(record.deadline.state_limit === "NOT VERIFIED" ? ["The state time limit to file"] : []),
    ...record.contacts.filter(contact => contact.status !== "VERIFIED").map(contact => `A phone number for the ${contact.office}`),
  ];
}

/** Offices that decide or investigate a claim, as opposed to those that give advice. */
const DECIDING_ROLES = new Set([
  "adult_protective_services", "discrimination_state", "insurance_department", "medicaid_office", "snap_office",
  "social_security", "state_agency", "state_fair_housing", "state_labor_office",
]);

/** The offices Find Help has checked for one problem in one place, from the same record its steps use. */
export function find_checked_offices(
  problem: FindHelpProblemKey,
  state_code: string,
  fits_claim: (role: string) => boolean,
  today = today_pacific(),
): CheckedOffices | null {
  const record = CHECKED_STEP_LISTS[problem]?.find(item => item.state === state_code);
  const contacts = record?.contacts.filter(({ role, status }) =>
    status === "VERIFIED" && !FACT_ROLES.has(role) && fits_claim(role)
    && (role === "social_security" || !NATIONAL_ROLES.has(role))) ?? [];
  if (!record || contacts.length === 0) return null;
  return {
    checked_on: record.date_checked,
    offices: contacts.map(contact => open_or_closed(record, contact, today)),
    has_deciding_office: contacts.some(({ role }) => DECIDING_ROLES.has(role)),
  };
}

/** The checked step list for one problem in one place, or a plain "not checked". */
export function find_checked_step_list(
  problem: FindHelpProblemKey,
  state_code: string,
  today = today_pacific(),
): FindHelpStepListResult {
  const record = CHECKED_STEP_LISTS[problem]?.find(item => item.state === state_code);
  if (!record) return { status: "not_checked" };
  const [main_contact] = record.contacts;
  const { plain, source, state_limit } = record.deadline;
  const limit = confirmed_limit(state_limit);
  return {
    status: "checked",
    list: {
      // Which benefits office to call depends on the benefit, so step 3 says it instead.
      office: problem === "benefits_denial" || main_contact.status !== "VERIFIED" ? null : open_or_closed(record, main_contact, today),
      confirmed: {
        offices: record.contacts
          .filter(({ role, status }) => status === "VERIFIED" && !NATIONAL_ROLES.has(role) && !FACT_ROLES.has(role))
          .map(to_office),
        time_limit: limit.confirmed,
      },
      not_confirmed: not_confirmed_facts(record),
      deadline: {
        text: plain,
        note: typeof source === "string"
          ? `${source}.`
          : state_limit === "NOT VERIFIED"
            ? "We haven't confirmed the time limit set by your state or territory. It may be shorter, so ask for the last day to file on your first call."
            : limit.rule,
        source_urls: typeof source === "string" ? [] : source,
      },
      checked_on: record.date_checked,
      source_urls: record.official_sources,
      local: (record.local ?? []).map(place => ({
        place: place.place,
        applies_to: place.applies_to,
        steps: place.steps.map(step => drop_past_dates(step, place.contacts, today)).filter(Boolean),
        pages: place.contacts.flatMap(({ office, web }) => web ? [{ office, url: web }] : []),
      })),
      steps: current_steps(record, today).map(step => ({
        step_number: Number(step.step),
        action: step.action_required,
        deadline: step.deadline,
        contact: step.agency___contact === "You" ? null : step.agency___contact,
        documents: step.documents_needed,
      })),
    },
  };
}
