/**
 * Find Help: the six problems Lighthouse holds state step lists for, and the
 * national office a person can reach today in any state.
 *
 * Every contact and time limit below was read at the address in its
 * source_url on the date in read_on. Read it again before changing a word.
 */
export const FIND_HELP_PROBLEM_KEYS = [
  "wage_theft",
  "employment_discrimination",
  "housing_violation",
  "benefits_denial",
  "insurance_denial",
  "elder_abuse",
] as const;

export type FindHelpProblemKey = (typeof FIND_HELP_PROBLEM_KEYS)[number];

export interface FindHelpSource {
  label: string;
  url: string;
  read_on: string;
}

export interface FindHelpContact {
  name: string;
  phone?: { label: string; href: string };
  link?: { label: string; url: string };
  what_they_do: string;
  source: FindHelpSource;
}

export interface FindHelpDeadline {
  text: string;
  source: FindHelpSource;
  /** Places where this rule doesn't apply. */
  except?: readonly string[];
  /** The only places where this rule applies. */
  only?: readonly string[];
}

export interface FindHelpProblem {
  key: FindHelpProblemKey;
  label: string;
  /** Why this help is offered, in words the person can check against their own situation. */
  why: string;
  do_first: string;
  contacts: FindHelpContact[];
  deadlines: FindHelpDeadline[];
  /** Opening on the intake page that fits, for the second choice. */
  intake_situation: string;
}

export const LEGAL_AID_CONTACT: FindHelpContact = {
  name: "Free legal aid in your state",
  link: { label: "Open LawHelp.org", url: "https://www.lawhelp.org/" },
  what_they_do: "Refers you to nonprofit legal aid offices in every state and territory, with free forms and guides. Each office sets its own rules on who it can take.",
  source: { label: "LawHelp.org", url: "https://www.lawhelp.org/", read_on: "2026-12-22" },
};

/** 7 CFR 271.2 defines the SNAP states without these three territories. */
const PLACES_WITHOUT_SNAP = ["AS", "MP", "PR"] as const;

/** Offered under every problem, for whatever the office above cannot do. */
export const LOCAL_HELP_CONTACT: FindHelpContact = {
  name: "211, local help of any kind",
  phone: { label: "211", href: "tel:211" },
  link: { label: "Open 211.org", url: "https://www.211.org/" },
  what_they_do: "Trained helpers look up services near you, 24 hours a day. The call is confidential.",
  source: { label: "211.org", url: "https://www.211.org/about-us", read_on: "2026-12-23" },
};

export const FIND_HELP_PROBLEMS: readonly FindHelpProblem[] = [
  {
    key: "wage_theft",
    label: "My employer didn't pay me what I'm owed",
    why: "You said your pay is missing or short. This federal office takes complaints about unpaid wages and overtime.",
    do_first: "Write down the days and hours you worked and what you were paid. Keep pay stubs, schedules and messages.",
    contacts: [
      {
        name: "U.S. Department of Labor, Wage and Hour Division",
        phone: { label: "866-487-9243", href: "tel:+18664879243" },
        link: { label: "See how to file a complaint", url: "https://www.dol.gov/agencies/whd/contact/complaints" },
        what_they_do: "Takes your complaint and keeps your name confidential. Your employer may not punish you for filing.",
        source: { label: "Department of Labor", url: "https://www.dol.gov/agencies/whd/contact/complaints", read_on: "2026-10-26" },
      },
    ],
    deadlines: [
      {
        text: "Under federal law, a lawsuit for unpaid minimum wages or overtime must be filed within 2 years, or 3 years if the employer broke the law on purpose. Your state may have its own limit.",
        source: { label: "29 U.S.C. 255", url: "https://www.law.cornell.edu/uscode/text/29/255", read_on: "2026-12-22" },
      },
    ],
    intake_situation: "wage_theft",
  },
  {
    key: "employment_discrimination",
    label: "I'm being treated unfairly at work because of who I am",
    why: "You said you were treated unfairly at work because of who you are. This federal office takes job discrimination charges.",
    do_first: "Write down what happened, the dates, and who saw it. Keep messages and reviews.",
    contacts: [
      {
        name: "Equal Employment Opportunity Commission (EEOC)",
        phone: { label: "800-669-4000", href: "tel:+18006694000" },
        link: { label: "See the time limits", url: "https://www.eeoc.gov/time-limits-filing-charge" },
        what_they_do: "Takes charges of job discrimination. By ASL video phone: 844-234-5122. TTY: 800-669-6820.",
        source: { label: "EEOC", url: "https://www.eeoc.gov/time-limits-filing-charge", read_on: "2026-12-23" },
      },
    ],
    deadlines: [
      {
        text: "File within 180 days of what happened. That becomes 300 days if a state or local agency enforces a law against the same kind of discrimination. Federal employees and applicants generally have 45 days to contact their agency's EEO counselor.",
        source: { label: "EEOC", url: "https://www.eeoc.gov/time-limits-filing-charge", read_on: "2026-12-23" },
      },
    ],
    intake_situation: "workplace_discrimination",
  },
  {
    key: "housing_violation",
    label: "I'm facing eviction or my home isn't safe",
    why: "You said you may lose your home or it isn't safe. Tenant rules are set by your state and city, so a local legal aid office is the place to start.",
    do_first: "If you have court papers, find the hearing or answer date on them now and call legal aid today. Keep the lease, notices, rent records and photos.",
    contacts: [
      LEGAL_AID_CONTACT,
      {
        name: "Housing counselor",
        phone: { label: "855-411-2372", href: "tel:+18554112372" },
        link: { label: "Find a counselor near you", url: "https://www.consumerfinance.gov/find-a-housing-counselor/" },
        what_they_do: "Finds you a counselor who can give advice on renting, often at little or no cost.",
        source: { label: "Consumer Financial Protection Bureau", url: "https://www.consumerfinance.gov/find-a-housing-counselor/", read_on: "2026-12-22" },
      },
    ],
    deadlines: [],
    intake_situation: "tenant_rights",
  },
  {
    key: "benefits_denial",
    label: "My benefits were denied or cut",
    why: "You said a benefit was denied or cut. You can ask for a hearing, and legal aid offices help people do that.",
    do_first: "Find the date on your notice and the date it gives for asking for a hearing. Keep the envelope.",
    contacts: [LEGAL_AID_CONTACT],
    deadlines: [
      {
        text: "Your notice gives the date for your own benefit. For food stamps (SNAP), you can ask for a hearing on a cut or denial from the past 90 days. If you ask before the date your notice gives for the change, SNAP generally continues while you wait. If you lose, you may have to pay it back.",
        source: { label: "7 CFR 273.15", url: "https://www.law.cornell.edu/cfr/text/7/273.15", read_on: "2026-12-21" },
        except: PLACES_WITHOUT_SNAP,
      },
      {
        text: "Your notice gives the date for your own benefit. The food stamps (SNAP) time limit doesn't apply here, because this territory runs its own food program. Ask the office on your notice how long you have to appeal, and whether your benefits can continue while you wait.",
        source: { label: "7 CFR 271.2", url: "https://www.law.cornell.edu/cfr/text/7/271.2", read_on: "2026-12-24" },
        only: PLACES_WITHOUT_SNAP,
      },
    ],
    intake_situation: "snap_denial",
  },
  {
    key: "insurance_denial",
    label: "My health insurance said no",
    why: "You said your health plan refused to pay or approve care. You can appeal to the plan, then ask for an outside review.",
    do_first: "Find the denial notice, your claim number and your insurance ID number. Ask your doctor for a letter. If the notice gives different dates than the ones here, follow the notice.",
    contacts: [
      {
        name: "Your plan's appeal, step by step",
        link: { label: "See how to appeal at HealthCare.gov", url: "https://www.healthcare.gov/appeal-insurance-company-decision/internal-appeals/" },
        what_they_do: "Shows what to send your plan. Your state's Consumer Assistance Program can file the appeal for you, if your state has one. If waiting could seriously harm you, ask for a fast appeal.",
        source: { label: "HealthCare.gov", url: "https://www.healthcare.gov/appeal-insurance-company-decision/internal-appeals/", read_on: "2026-12-23" },
      },
    ],
    deadlines: [
      {
        text: "File the appeal with your plan within 180 days of the denial notice.",
        source: { label: "HealthCare.gov", url: "https://www.healthcare.gov/appeal-insurance-company-decision/internal-appeals/", read_on: "2026-12-23" },
      },
      {
        text: "If the plan still says no, ask in writing for an outside review within 4 months of its final notice.",
        source: { label: "HealthCare.gov", url: "https://www.healthcare.gov/appeal-insurance-company-decision/external-review/", read_on: "2026-12-23" },
      },
    ],
    intake_situation: "health_insurance_denial",
  },
  {
    key: "elder_abuse",
    label: "An older person is being hurt, neglected or cheated",
    why: "You said an older person is being harmed. Adult Protective Services in their state takes these reports.",
    do_first: "If anyone is in danger now, call 911.",
    contacts: [
      {
        name: "Adult Protective Services, state by state",
        link: { label: "Find the number for their state", url: "https://www.napsa-now.org/help-in-your-area/" },
        what_they_do: "Takes reports of abuse. Report in the state where the older person lives.",
        source: { label: "U.S. Department of Justice", url: "https://www.justice.gov/elderjustice/find-support-elder-abuse", read_on: "2026-12-16" },
      },
      {
        name: "Eldercare Locator",
        phone: { label: "800-677-1116", href: "tel:+18006771116" },
        what_they_do: "Connects you by call or text to services for older adults and their families.",
        source: { label: "Administration for Community Living", url: "https://eldercare.acl.gov/", read_on: "2026-12-22" },
      },
    ],
    deadlines: [],
    intake_situation: "elder_neglect",
  },
];

/** The help links on the Welcome page that match one of the six problems. */
export const FIND_HELP_BY_SITUATION: Readonly<Record<string, FindHelpProblemKey>> = {
  wage_theft: "wage_theft",
  workplace_discrimination: "employment_discrimination",
  lgbtq_workplace_harassment: "employment_discrimination",
  tenant_rights: "housing_violation",
  medicaid_denial: "benefits_denial",
  snap_denial: "benefits_denial",
  tanf_denial: "benefits_denial",
  unemployment_denial: "benefits_denial",
  health_insurance_denial: "insurance_denial",
  prior_authorization_denial: "insurance_denial",
  nursing_home_abuse: "elder_abuse",
  elder_neglect: "elder_abuse",
};

/**
 * Categories on the category pages that are about exactly one of the six
 * problems. "Insurance & Healthcare" is not here: it also covers hospital
 * bills and malpractice, where appeal steps would be the wrong help.
 */
export const FIND_HELP_BY_CATEGORY: Readonly<Record<string, FindHelpProblemKey>> = {
  housing: "housing_violation",
  benefits: "benefits_denial",
  elder: "elder_abuse",
};

/** The time limits that apply in a place. With no place picked, the ones most places share. */
export function deadlines_in(problem: FindHelpProblem, state_code: string): FindHelpDeadline[] {
  return problem.deadlines.filter(({ except, only }) =>
    !except?.includes(state_code) && (!only || only.includes(state_code)));
}

export function is_find_help_problem(value: string | null | undefined): value is FindHelpProblemKey {
  return FIND_HELP_PROBLEM_KEYS.some(key => key === value);
}

/** What the intake could tell from a person's own words. Null means it has to ask. */
export interface StoryFindHelp {
  problem: FindHelpProblemKey | null;
  state_code: string | null;
  /** The story describes a partner hurting or threatening them. */
  partner_danger: boolean;
}

/** Address of Find Help for one of the Welcome links, or null when it matches no problem. */
export function find_help_path(situation: string): string | null {
  const problem = Object.hasOwn(FIND_HELP_BY_SITUATION, situation) ? FIND_HELP_BY_SITUATION[situation] : null;
  return problem ? `/find-help?${new URLSearchParams({ problem, situation })}` : null;
}

export function category_find_help_path(category: string): string {
  const problem = Object.hasOwn(FIND_HELP_BY_CATEGORY, category) ? FIND_HELP_BY_CATEGORY[category] : null;
  return problem ? `/find-help?${new URLSearchParams({ problem })}` : "/find-help";
}

export interface StepListOffice {
  name: string;
  phone: string | null;
  url: string | null;
}

export interface CheckedOffices {
  offices: StepListOffice[];
  checked_on: string;
  /** One of them decides or investigates the claim; the others give advice. */
  has_deciding_office: boolean;
}

export interface CheckedStepList {
  steps: Array<{ step_number: number; action: string; deadline: string; contact: string | null; documents: string }>;
  /** The one office to start with; null when it depends on the person's own case or its phone is not confirmed. */
  office: StepListOffice | null;
  /** What we read at an official source for this place, beyond national rules and phone lines. */
  confirmed: { offices: StepListOffice[]; time_limit: boolean };
  not_confirmed: string[];
  deadline: { text: string; note: string | null; source_urls: string[] };
  local: Array<{ place: string; applies_to: string; steps: string[]; pages: Array<{ office: string; url: string }> }>;
  checked_on: string;
  source_urls: string[];
}

export type FindHelpStepListResult =
  | { status: "checked"; list: CheckedStepList }
  | { status: "not_checked" };

/** The start of a case page: the dates the person gave and the way to their next step. */
export interface CaseFootholdData {
  dates: Array<{ description: string; date: string }>;
  find_help_path: string;
  /** Where the problem came from: the evidence review, the typed story, or nowhere yet. */
  found_in: "eviction" | "story" | null;
}
