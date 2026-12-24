import { deadline_jurisdiction_code } from "./resolution-deadline-contract";
import { find_checked_offices } from "./find-help";
import { get_reviewed_claim_reference } from "./reviewed-claim-references";
import {
  FIND_HELP_BY_CATEGORY,
  FIND_HELP_PROBLEMS,
  LEGAL_AID_CONTACT,
  LOCAL_HELP_CONTACT,
  type CheckedOffices,
  type FindHelpContact,
  type FindHelpProblemKey,
} from "../shared/find-help";

export type stored_agency = {
  id: number;
  agency: string;
  domain: string | null;
  statute: string | null;
  complaint_pathway: string | null;
  /** Names the state list the row came from, such as `...:ob_north_carolina_4`. */
  added_by: string | null;
};

export type state_office = { id: number; name: string; handles: string | null; site: string | null };

/** The state whose list a stored office came from. Null when the row doesn't say. */
export function office_state(added_by: string | null): string | null {
  const place = /:ob_([a-z_]+?)_\d+$/.exec(added_by ?? "")?.[1];
  return place ? deadline_jurisdiction_code(place.replace(/_/g, " ")) : null;
}

/** What the office handles: the first part of the stored note, unless it holds a time limit. */
export function handles_line(note: string | null): string | null {
  const first = (note ?? "").split(/\s+—\s+|;\s*/)[0].trim();
  return first && !/\d|\b(?:deadline|SOL|statute of limitations)\b/i.test(first) ? first : null;
}

function office_name(name: string): string {
  return name.replace(/\s*\([^()]*\b(?:Primary|Federal Hook)\b[^()]*\)/g, "").trim();
}

function office_site(pathway: string | null): string | null {
  const site = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[\w./-]*)?/i.exec((pathway ?? "").trim())?.[0];
  return site ? `https://${site}` : null;
}

/** A Nation's own offices are listed when that Nation has agreed to how it is shown. */
const is_native_nation_office = (row: stored_agency) => /\b(?:tribe|tribal|nation)\b/i.test(row.agency);

/** The stored list files benefits offices under the benefit, not under the word "benefits". */
const ALSO_CALLED: Readonly<Record<string, string[]>> = {
  benefits: ["snap", "medicaid", "tanf", "unemployment"],
};

/** Stored offices for one state only. An office with no known state is never shown. */
export function offices_for_state(rows: stored_agency[], state_code: string | null, subject: string): state_office[] {
  if (!state_code || state_code === "federal") return [];
  const words = subject.toLowerCase().split(/[^a-z]+/).filter(word => word.length > 2)
    .flatMap(word => [word, ...(ALSO_CALLED[word] ?? [])]);
  if (words.length === 0) return [];
  const about = new RegExp(`\\b(?:${words.join("|")})\\b`, "i");
  return rows.filter(row => office_state(row.added_by) === state_code && !is_native_nation_office(row))
    .filter(row => about.test([row.agency, row.domain, row.statute].join(" ").replace(/_/g, " ")))
    .map(row => ({
      id: row.id, name: office_name(row.agency),
      handles: handles_line(row.statute), site: office_site(row.complaint_pathway),
    }));
}

const PROBLEM_BY_CLAIM: Readonly<Record<string, FindHelpProblemKey>> = {
  wage_theft: "wage_theft",
  overtime_violation: "wage_theft",
  emp_005_wage_theft_minimum_wage_violation: "wage_theft",
  emp_006_wage_theft_overtime_violation: "wage_theft",
  discrimination_employment: "employment_discrimination",
  hostile_work_environment: "employment_discrimination",
  failure_to_accommodate_disability: "employment_discrimination",
  emp_001_race_color_discrimination_disparate_treatment: "employment_discrimination",
  emp_002_sex_gender_discrimination_disparate_treatment: "employment_discrimination",
  emp_003_disability_discrimination_failure_to_accommodate: "employment_discrimination",
  emp_004_retaliation_all_employment_civil_rights: "employment_discrimination",
};

/** One name for a claim, whether it came as a catalog name or a source number such as BEN-003. */
function claim_name(claim_type: string): string {
  const claim = claim_type.trim();
  return (get_reviewed_claim_reference(claim)?.claim_type_id ?? claim).toLowerCase();
}

/** The Find Help problem a claim belongs to, or null when none of the six fits. */
export function claim_problem(claim_type: string, domain?: string): FindHelpProblemKey | null {
  const claim = claim_name(claim_type);
  const category = (domain ?? "").trim().toLowerCase();
  if (Object.hasOwn(PROBLEM_BY_CLAIM, claim)) return PROBLEM_BY_CLAIM[claim];
  return Object.hasOwn(FIND_HELP_BY_CATEGORY, category) ? FIND_HELP_BY_CATEGORY[category] : null;
}

const DISCRIMINATION_OFFICES = ["discrimination_state", "state_fair_housing", "fair_housing_local"];

/** Offices in a problem's checked list that don't handle this claim. */
const NOT_FOR_CLAIM: Readonly<Record<string, string[]>> = {
  ben_001_medicaid_denial_wrongful_termination_or_reduction: ["snap_office", "social_security"],
  ben_002_snap_food_stamps_wrongful_denial_or_termination: ["medicaid_office", "social_security"],
  ben_003_social_security_disability_ssdi_ssi_denial: ["snap_office", "medicaid_office"],
  discrimination_housing: ["eviction_lawyer_screening"],
  failure_to_accommodate_disability_housing: ["eviction_lawyer_screening"],
  hou_001_housing_discrimination_race_national_origin_fha: ["eviction_lawyer_screening"],
  hou_002_housing_discrimination_disability_reasonable_accommodation: ["eviction_lawyer_screening"],
  hou_003_source_of_income_discrimination_housing_voucher_section_8: ["eviction_lawyer_screening"],
  eviction_unlawful: DISCRIMINATION_OFFICES,
  retaliatory_eviction: DISCRIMINATION_OFFICES,
  habitability_violation: DISCRIMINATION_OFFICES,
  illegal_rent_increase: DISCRIMINATION_OFFICES,
  hou_004_vawa_housing_protection_dv_sa_stalking: DISCRIMINATION_OFFICES,
  hou_005_illegal_eviction_lockout: DISCRIMINATION_OFFICES,
};

/** The offices Find Help has checked for this claim in this state, or null when it has none. */
export function checked_offices(claim_type: string, domain: string | undefined, state_code: string | null): CheckedOffices | null {
  const problem = claim_problem(claim_type, domain);
  if (!problem || !state_code) return null;
  const claim = claim_name(claim_type);
  const left_out = Object.hasOwn(NOT_FOR_CLAIM, claim) ? NOT_FOR_CLAIM[claim] : [];
  return find_checked_offices(problem, state_code, role => !left_out.includes(role));
}

/** Offices that take people from every state, each read at its source. */
export function national_offices(problem: FindHelpProblemKey | null): FindHelpContact[] {
  const own = FIND_HELP_PROBLEMS.find(item => item.key === problem)?.contacts ?? [];
  return [...new Set([...own, LEGAL_AID_CONTACT, LOCAL_HELP_CONTACT])];
}

export function claim_find_help_path(problem: FindHelpProblemKey | null, state_code: string | null): string {
  const params = new URLSearchParams();
  if (problem) params.set("problem", problem);
  if (state_code && state_code !== "federal") params.set("state", state_code);
  const query = params.toString();
  return query ? `/find-help?${query}` : "/find-help";
}

export const DEADLINE_NOT_CHECKED =
  "We haven't checked the time limit for this yet, so we don't show one. Some time limits are only days long, so ask today how long you have.";

/** No stored time limit is read here until each one is checked against its law. */
export function deadline_not_checked(jurisdiction: string | undefined) {
  return {
    status: "unresolved" as const,
    reason: "not_checked" as const,
    message: DEADLINE_NOT_CHECKED,
    jurisdiction_code: deadline_jurisdiction_code(jurisdiction),
    has_urgent_deadline: null,
    nearest_deadline_days: null,
    deadline_date: null,
  };
}
