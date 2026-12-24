import { find_phone_numbers } from "@shared/contact-details";
import { FIND_HELP_BY_CATEGORY, FIND_HELP_BY_SITUATION, is_find_help_problem, type FindHelpProblemKey } from "@shared/find-help";
import type { SupportEntry, SupportGroup, SupportHelp } from "@shared/support-help";
import { pool } from "./db";
import type { case_state } from "./case-state";

export const PIPELINE_DOMAIN_MAP: Record<string, string> = {
  tenant_rights: "housing",
  housing_discrimination: "housing",
  eviction_defense: "housing",
  section8_disputes: "housing",
  voucher_termination: "housing",
  benefits_denial: "benefits",
  snap_denial: "benefits",
  public_assistance_dispute: "benefits",
  social_security_disability: "benefits",
  veterans_benefits: "benefits",
  workplace_discrimination: "employment",
  wrongful_termination: "employment",
  workers_compensation: "employment",
  wage_theft: "employment",
  unemployment_benefits: "employment",
  insurance_claim_denial: "healthcare",
  health_insurance_denial: "healthcare",
  medical_malpractice: "healthcare",
  medicaid_denial: "healthcare",
  medicare_denial: "healthcare",
  domestic_violence: "safety",
  emergency_safety: "safety",
  immediate_threat: "safety",
  human_trafficking: "safety",
  custody: "family",
  custody_dispute: "family",
  family_law: "family",
  child_welfare: "family",
  juvenile_case: "family",
  elder_abuse: "elder",
  eldercare: "elder",
  nursing_home_abuse: "elder",
  disability_rights: "disability",
  ada_accommodation_dispute: "disability",
  debt_collection_abuse: "consumer",
  predatory_lending: "consumer",
  consumer_fraud: "consumer",
  identity_theft: "consumer",
  general_legal_question: "legal",
  pro_se_assistance: "legal",
  complaint_filing: "legal",
  document_review: "legal",
  legal_research: "legal",
  records_request: "legal",
  // Topics a person can pick on Welcome.
  tribal_housing: "housing",
  lgbtq_housing_discrimination: "housing",
  lgbtq_workplace_harassment: "employment",
  lgbtq_healthcare_denial: "healthcare",
  parental_rights_termination: "family",
  guardianship_abuse: "elder",
  elder_financial_exploitation: "elder",
  tax_dispute: "consumer",
  securities_fraud: "consumer",
  // Topics the intake can find in what a person writes, or a person can pick on the mental health page.
  hoa_disputes: "housing",
  landlord_harassment: "housing",
  foreclosure_dispute: "housing",
  property_rights: "housing",
  mobile_home_park_dispute: "housing",
  utility_shutoff_abuse: "housing",
  code_enforcement_retaliation: "housing",
  short_term_rental_dispute: "housing",
  benefits_overpayment_recoupment: "benefits",
  medicaid_ltc_eligibility: "benefits",
  labor_violation: "employment",
  workplace_harassment: "employment",
  gig_worker_misclassification: "employment",
  non_compete_dispute: "employment",
  wage_garnishment_error: "employment",
  workplace_surveillance: "employment",
  hospital_billing_abuse: "healthcare",
  medical_record_access: "healthcare",
  disability_claim_denial: "healthcare",
  prior_authorization_abuse: "healthcare",
  surprise_billing: "healthcare",
  pharmacy_benefit_manager_dispute: "healthcare",
  medical_device_injury: "healthcare",
  involuntary_hold: "healthcare",
  polypharmacy_harm: "healthcare",
  discharge_failure: "healthcare",
  restraint_seclusion: "healthcare",
  record_correction: "healthcare",
  domestic_violence_emergency: "safety",
  foster_care: "family",
  guardianship: "family",
  family_services_failure: "family",
  child_support_modification: "family",
  adoption_disruption: "family",
  kinship_placement_dispute: "family",
  supervised_visitation_dispute: "family",
  family_separation_case: "family",
  long_term_care_neglect: "elder",
  vulnerable_adult_protection: "elder",
  medicare_elder_fraud: "elder",
  home_health_agency_misconduct: "disability",
  bankruptcy_dispute: "consumer",
  financial_exploitation: "consumer",
  crypto_fraud: "consumer",
  online_marketplace_fraud: "consumer",
  subscription_trap_billing: "consumer",
  bank_account_closure: "consumer",
};

/**
 * The kinds of help an entry can be, read from its own `category`. The table
 * spells one kind many ways ("legal_aid", "Legal Aid", "legal_aid_hotline"),
 * so each kind is a pattern. The words are plain, so Postgres and the browser
 * read them the same.
 */
interface HelpKind {
  label: string;
  category: string;
  /** Offices, where one phone means one office however often it is listed. Programs can share a phone. */
  one_per_phone: boolean;
  /** Offices of this kind that the table files under another category, by the start of their name. */
  also_named?: string;
  /** The nationwide office and the state's own take the same complaint, so both are shown together, first. */
  starts_the_list?: boolean;
  /** Another spelling of nationwide that this kind's entries use. Other kinds use it for something else, so it counts here only. */
  also_nationwide?: string;
  /** The office that leads to everyone's own, by the start of its name. The box folds a long group, so it goes on top. */
  leads_the_group?: string;
}

export const HELP_KINDS = {
  legal: { label: "Free legal help", category: "legal[ _]aid(_organization|_hotline|_system)?$|legal_self_help|legal_resource_directory|pro_bono", one_per_phone: true },
  housing_rights: { label: "Renters' rights and housing complaints", category: "tenant|landlord|fair[ _]housing|housing_discrimination|housing_and_|_and_housing|housing_legal", one_per_phone: true },
  housing: { label: "Housing and help with rent", category: "^housing$|^housing_(rent|provider|resource|assistance_program|counseling_network)$|supportive_housing", one_per_phone: false },
  utilities: { label: "Help with utility bills", category: "^(regional_)?utilit(y|ies)(_assistance(_program)?)?$", one_per_phone: false, also_nationwide: "federal_state" },
  appeals: { label: "Benefits appeals", category: "benefits_appeals|fair hearings|administrative hearings", one_per_phone: true },
  benefits: { label: "Benefits programs and offices", category: "^benefits_office$|^cash_assistance$|^government_benefit$", one_per_phone: false },
  food: { label: "Food", category: "^food_(nutrition|resource|support|bank|security_network)$|food_security_organization", one_per_phone: true },
  discrimination: {
    label: "Job discrimination complaints",
    category: "^civil_rights_enforcement$|employment_([a-z_]*_)?(discrimination|civil_rights)|^age_and_disability_discrimination$",
    one_per_phone: true,
    also_named: "^(alaska state commission for human rights|hawaii civil rights commission|idaho human rights commission|vt attorney general . civil rights unit)",
    starts_the_list: true,
  },
  work_rights: { label: "Workers' rights complaints", category: "^wage|labor_(board|enforcement|relations)|_labor_enforcement|workplace_|employment_discrimination|employment_and_|_and_employment|employment_rights", one_per_phone: true },
  jobs: { label: "Jobs and unemployment", category: "^employment$|^employment_(service|resource)$|state_employment_agency|^unemployment", one_per_phone: false },
  coverage: { label: "Health coverage complaints and appeals", category: "insurance_appeals|medicaid_and_medicare|medicare_appeals|medical_claims", one_per_phone: true },
  health: { label: "Health care and coverage", category: "^healthcare|health_center|healthcare_program|^clinic$|hospital|insurance_appeals|medicaid_and_medicare|medicare_appeals|medical_claims", one_per_phone: false },
  safety: { label: "Domestic violence and safety", category: "domestic_violence|sexual_assault|victim_support", one_per_phone: true },
  children: { label: "Children and families", category: "^child(care|_advocacy|_abuse)|foster", one_per_phone: true },
  elder: { label: "Help for older adults", category: "elder|senior|nursing", one_per_phone: true },
  disability: { label: "Disability rights", category: "disability|^ada_", one_per_phone: true },
  // For care and facilities. The wider kind above also holds offices for jobs and public places.
  care_rights: {
    label: "Disability rights", category: "disability_(rights|advocacy)_|institutional_rights", one_per_phone: true,
    // Each state's own disability rights group, and the network whose page lists all of them.
    also_named: "^(disability law center (of alaska|\\(dlc\\))|az center for disability law|disability rights (connecticut|florida|new jersey|vermont)|disabilities rights center of nh|ri disability law center|national disability rights network \\(ndrn\\))",
    leads_the_group: "^national disability rights network",
  },
  consumer: { label: "Consumer complaints", category: "consumer|credit reporting", one_per_phone: true },
} as const satisfies Record<string, HelpKind>;

export type HelpKindKey = keyof typeof HELP_KINDS;
const HELP_KIND_KEYS = Object.keys(HELP_KINDS) as HelpKindKey[];
const help_kind = (kind: HelpKindKey): HelpKind => HELP_KINDS[kind];

/** Which kinds of help each area of life needs, in the order they are shown. */
export const KINDS_BY_DOMAIN: Readonly<Record<string, readonly HelpKindKey[]>> = {
  housing: ["housing_rights", "legal", "housing"],
  benefits: ["appeals", "benefits", "food", "legal"],
  employment: ["work_rights", "legal", "jobs"],
  healthcare: ["health", "legal"],
  safety: ["safety", "legal"],
  family: ["children", "legal"],
  elder: ["elder", "legal"],
  disability: ["disability", "legal"],
  consumer: ["consumer", "legal"],
  legal: ["legal"],
};

/** Topics whose help isn't their whole area's, or comes in another order. */
const KINDS_BY_TOPIC: Readonly<Record<string, readonly HelpKindKey[]>> = {
  snap_denial: ["appeals", "food", "benefits", "legal"],
  // Wage and labor offices don't take most discrimination complaints. The EEOC and the state's civil rights office do.
  workplace_discrimination: ["discrimination", "legal", "work_rights", "jobs"],
  lgbtq_workplace_harassment: ["discrimination", "legal", "work_rights", "jobs"],
  // Who takes a complaint comes before hospitals and clinics.
  lgbtq_healthcare_denial: ["coverage", "legal", "health"],
  // A parent needs a lawyer. The area's other entries are child care offices and abuse hotlines.
  parental_rights_termination: ["legal"],
  // Consumer complaint offices don't take tax problems, and the consumer bureau doesn't take investments.
  tax_dispute: ["legal"],
  securities_fraud: ["legal"],
  // An owner's problem, which renters' groups and shelters don't take.
  hoa_disputes: ["legal"],
  property_rights: ["legal"],
  code_enforcement_retaliation: ["legal"],
  foreclosure_dispute: ["legal", "consumer"],
  // The home is theirs or the bill is the problem, so not shelters and rent help.
  mobile_home_park_dispute: ["housing_rights", "legal"],
  utility_shutoff_abuse: ["utilities", "legal"],
  short_term_rental_dispute: ["consumer", "legal"],
  benefits_overpayment_recoupment: ["appeals", "legal", "benefits"],
  medicaid_ltc_eligibility: ["coverage", "appeals", "legal"],
  // The person has a job, so not job offices.
  labor_violation: ["work_rights", "legal"],
  workplace_harassment: ["discrimination", "legal", "work_rights"],
  gig_worker_misclassification: ["work_rights", "legal"],
  // A contract, which wage and labor offices don't handle.
  non_compete_dispute: ["legal"],
  workplace_surveillance: ["work_rights", "legal"],
  wage_garnishment_error: ["legal", "consumer"],
  // A bill or a refusal, so who takes a complaint and not hospitals and clinics.
  hospital_billing_abuse: ["coverage", "consumer", "legal"],
  surprise_billing: ["coverage", "legal"],
  prior_authorization_abuse: ["coverage", "legal"],
  pharmacy_benefit_manager_dispute: ["coverage", "legal"],
  medical_record_access: ["legal"],
  medical_device_injury: ["legal"],
  // The words that lead here are about SSDI and SSI. Social Security hears those appeals, not a state office.
  disability_claim_denial: ["legal", "benefits"],
  // Rights inside a facility. Each state's disability rights group takes these.
  involuntary_hold: ["care_rights", "legal"],
  polypharmacy_harm: ["care_rights", "legal"],
  discharge_failure: ["care_rights", "legal"],
  restraint_seclusion: ["care_rights", "legal"],
  record_correction: ["care_rights", "legal"],
  home_health_agency_misconduct: ["care_rights", "legal"],
  // Court problems. The area's other entries are child care offices and abuse hotlines.
  foster_care: ["legal"],
  guardianship: ["legal"],
  family_services_failure: ["legal"],
  child_support_modification: ["legal"],
  adoption_disruption: ["legal"],
  kinship_placement_dispute: ["legal"],
  supervised_visitation_dispute: ["legal"],
  family_separation_case: ["legal"],
  bankruptcy_dispute: ["legal"],
};

/**
 * Three topics the intake can find have no list, because nothing stored fits:
 * child_abuse, child_endangerment and missing_person. No state's child abuse
 * line is stored here, and nobody stored takes a missing person report. The
 * box points to who to call instead.
 */

/** Topics whose Find Help problem isn't their area's. With null, a person picks it there. */
const FIND_HELP_BY_TOPIC: Readonly<Record<string, FindHelpProblemKey | null>> = {
  hoa_disputes: null,
  property_rights: null,
  code_enforcement_retaliation: null,
  foreclosure_dispute: null,
  utility_shutoff_abuse: null,
  short_term_rental_dispute: null,
  medicare_elder_fraud: null,
  prior_authorization_abuse: "insurance_denial",
  disability_claim_denial: "benefits_denial",
  workplace_harassment: "employment_discrimination",
};

/** Legal help that says it takes one kind of problem is shown for that problem only, and ahead of general help when it is the topic's main one. */
const LEGAL_SPECIALTIES: ReadonlyArray<{ says: RegExp; needs: HelpKindKey }> = [
  { says: /renter|tenant|evict/i, needs: "housing_rights" },
  { says: /unemploy/i, needs: "jobs" },
];

const FEDERAL_SPELLINGS = ["us", "federal", "national", "united states", "us-federal"];

/** Entries for one city or county, told apart from the ones for the whole state. */
const LOCAL_PLACES: Readonly<Record<string, string>> = {
  "wa-seattle": "Seattle",
  "wa-king-county": "King County",
  "az-phx": "Phoenix",
  "az-pima": "Pima County",
  "az-tus": "Tucson",
};

/**
 * Stored entries kept off the list because what they say is wrong or not
 * confirmed. The rows themselves are untouched. Remove each one here once its
 * rows are repaired. They are named by where they are stored: the live view
 * numbers its rows by position, so an id moves whenever a row is added.
 */
export const HELD_BACK: ReadonlyArray<{
  source_table: string;
  source_ids: readonly string[];
  name: string;
  reason: string;
  /** Set when a person in this state must be told that the kind is on file but not confirmed. */
  unconfirmed?: { state: string; kind: HelpKindKey };
}> = [
  { source_table: "normalized_civic_resource", source_ids: ["cc1e93c8-ec71-4a11-a342-6cfc95db24b6", "d8aa7b5a-1928-4f3a-9073-e403734b71b3"], name: "Housing Justice Project", reason: "Its phone and website aren't confirmed. Other entries for it, with the county bar's own page, still show." },
  { source_table: "registry_programs", source_ids: ["lmn_92cfd5ca4deca2e22decf2c4"], name: "Section 184 Indian Home Loan (WA)", reason: "Its website is a county housing authority's, not the loan program's." },
  { source_table: "registry_programs", source_ids: ["lmn_cdee12933cf663a582ccabf6"], name: "Working Families Tax Credit", reason: "Filed as food. The same credit is also stored under benefits, where it shows." },
  { source_table: "legal_enforcement_records", source_ids: ["345"], name: "Hawaii Civil Rights Commission", reason: "Its website is the labor department's front page. Another entry has the commission's own page, and shows." },
  { source_table: "registry_programs", source_ids: ["lmn_582942820df056b10d23115b"], name: "Tennessee Human Rights Commission", reason: "Which Tennessee office takes these complaints now isn't confirmed on the state's own page.", unconfirmed: { state: "TN", kind: "discrimination" } },
  { source_table: "registry_programs", source_ids: ["lmn_f6379b55f429c1541d779728"], name: "Puerto Rico Anti-Discrimination Unit", reason: "Its phone field also says the number isn't published, and it has no website.", unconfirmed: { state: "PR", kind: "discrimination" } },
  { source_table: "registry_programs", source_ids: ["lmn_ab33101e719386496165e612"], name: "Proyecto DILOU -- Disability Rights Puerto Rico", reason: "It has no website, and nothing confirms that it is the territory's disability rights group.", unconfirmed: { state: "PR", kind: "care_rights" } },
  { source_table: "registry_programs", source_ids: ["lmn_dcf459fc8ac4630560370e1b"], name: "VI Disability Rights Center (VIDRC)", reason: "Its phone is another office's, and is marked to verify.", unconfirmed: { state: "VI", kind: "care_rights" } },
  { source_table: "registry_programs", source_ids: ["lmn_df4e1161f86c8af90348b662"], name: "Disabilities Law Program — Community Legal Aid Society (CLASI)", reason: "The society's stored phones disagree, and its own page hasn't confirmed one.", unconfirmed: { state: "DE", kind: "care_rights" } },
  // State energy help. Some of these phones look like an agency's general line, and none is confirmed on the state's own page.
  ...([
    ["AL", "Alabama LIHEAP (DHR)", "normalized_civic_resource", ["e805570c-db98-4700-9bfb-c63eeb87fb87", "338835be-5b03-4a56-a3a6-538bd100ec02"]],
    ["CO", "Colorado LEAP (Energy Assistance)", "registry_programs", ["v313_f04cb43c9fce33337c4179e0"]],
    ["CT", "LIHEAP / Energy Assistance", "registry_programs", ["v313_25ec0dee8f621c61f362dac7"]],
    ["KY", "Kentucky LIHEAP / Low-Income Energy Assistance", "normalized_civic_resource", ["fd2f3de4-0b28-4e19-9980-f17ae9b59a0b", "55a0034e-9d8b-4212-91a7-dc383421472d"]],
    ["MI", "Michigan LIHEAP / MEAP (Energy Assistance)", "normalized_civic_resource", ["63484e89-7a84-4c44-87d1-f90ddac8ab23", "814906f4-1a0c-4c9a-8ed5-11e11ef189dc"]],
    ["MN", "Minnesota LIHEAP / Energy Assistance Program (EAP)", "normalized_civic_resource", ["448f173a-8c5a-4ddc-97c7-084bf7a2d2f8", "4818480c-36f0-448f-a759-f0948c053215"]],
    ["NC", "NC LIEAP / Energy Assistance (DHHS)", "normalized_civic_resource", ["8fe72484-ab43-4225-b920-fa4d29d81df7", "efc9b875-4a55-42f1-a37a-ac21240a5317"]],
    ["SC", "SC LIEAP / Energy Assistance (DSS)", "normalized_civic_resource", ["a79e291b-7df4-44f2-9a7b-60d1838e50ad", "6435e246-3459-4dcb-82a3-a9d89a04a9a8"]],
    ["VA", "Virginia LIHEAP / Fuel Assistance (DSS)", "normalized_civic_resource", ["91a3e83a-d149-42c4-b183-c6468ded21ca", "ddb8512c-cf25-4377-8106-e83914066384"]],
    ["WI", "Wisconsin WHEAP (Home Energy Assistance Program)", "normalized_civic_resource", ["e613927e-c957-4c9b-b214-f90a560fc697", "c72f7801-c90d-432e-90f7-26bde493ff2b"]],
  ] as const).map(([state, name, source_table, source_ids]) => ({
    source_table, source_ids, name, reason: "Its phone isn't confirmed as the state's energy help line.", unconfirmed: { state, kind: "utilities" as const },
  })),
  ...[
    { source_table: "legal_aid_organizations", source_ids: ["30011"] },
    { source_table: "normalized_civic_resource", source_ids: ["58275d45-ef3d-4a2a-9eb5-7517dfa62dd7", "b502c139-92f7-4d23-aae4-f1de1b013b7f"] },
    { source_table: "registry_programs", source_ids: ["lmn_2a01658fed7fead035684aac"] },
  ].map(rows => ({
    ...rows,
    name: "Community Legal Aid Society (Delaware)",
    reason: "Its rows disagree on the phone and the website. Show it once its statewide intake number is confirmed on its own page.",
    unconfirmed: { state: "DE", kind: "legal" as const },
  })),
];
const HELD_BACK_ROWS = HELD_BACK.flatMap(({ source_table, source_ids }) => source_ids.map(source_id => ({ source_table, source_id })));

/** A web address with or without its https://. File names and sentences stored as websites don't match. */
const WEB_ADDRESS = "^(https?://\\S+|([a-z0-9-]+\\.)+(gov|org|com|net|edu|us)(/\\S*)?)$";
const IS_WEB_ADDRESS = new RegExp(WEB_ADDRESS, "i");

/** An imported table that was stored under its file's name, such as "registry.docx table 10". It names no office. */
const FILE_NAME = "\\.(docx?|pdf|xlsx?|csv|json)(\\s|$)";

const ENTRIES_PER_KIND = 10;
/** A page that this many entries without a phone share is a list of offices, not one office's page. */
const SHARED_PAGE_ENTRIES = 6;

/** The table writes one state many ways: "WA", "wa-state", "Washington (WA)", "j_washington". */
export function state_spellings({ code, name }: case_state): string[] {
  const short = code.toLowerCase();
  const long = name.toLowerCase();
  const joined = long.replaceAll(" ", "_");
  return [short, long, joined, `j_${short}`, `j_${joined}`, `${short}-state`, `${long} state`, `${long} (${short})`, `state (${short})`];
}

interface ResourceRow {
  id: number;
  name: string;
  description: string | null;
  category: string;
  state_code: string | null;
  phone: string | null;
  website: string | null;
  email: string | null;
  eligibility_notes: string | null;
  apply_notes: string | null;
}

/**
 * Every active entry of these kinds for this place, before any limit, so the
 * right ones can't be crowded out by newer rows. An entry with no phone and no
 * website is left out: a person could do nothing with it. So is one named after
 * a file, because its phone and website could be anyone's.
 */
export async function read_entries(kinds: readonly HelpKindKey[], state: case_state | null): Promise<ResourceRow[]> {
  const local = state ? Object.keys(LOCAL_PLACES).filter(place => place.startsWith(`${state.code.toLowerCase()}-`)) : [];
  const places = [...(state ? state_spellings(state) : []), ...local, ...FEDERAL_SPELLINGS, ...kinds.flatMap(kind => help_kind(kind).also_nationwide ?? [])];
  const { rows }: { rows: ResourceRow[] } = await pool.query(
    `select id, name, description, category, state_code, phone, website, email, eligibility_notes, apply_notes
       from public.unified_resources
      where is_active = 1
        and coalesce(verification_status, '') <> 'flagged'
        and (category ~* $1 or name ~* any($7::text[]))
        and lower(btrim(state_code)) = any($2::text[])
        and (btrim(website) ~* $3 or phone ~ '[0-9]{3}')
        and name !~* $4
        and not exists (select 1 from unnest($5::text[], $6::text[]) as held(source_table, source_id)
                         where held.source_table = unified_resources.source_table and held.source_id = unified_resources.source_id)
      order by name, id`,
    [kinds.map(kind => HELP_KINDS[kind].category).join("|"), places, WEB_ADDRESS, FILE_NAME, HELD_BACK_ROWS.map(row => row.source_table), HELD_BACK_ROWS.map(row => row.source_id), kinds.flatMap(kind => help_kind(kind).also_named ?? [])],
  );
  return rows;
}

function to_entry(row: ResourceRow): SupportEntry | null {
  const address = row.website?.trim() ?? "";
  const website = !IS_WEB_ADDRESS.test(address) ? null : /^https?:/i.test(address) ? address : `https://${address}`;
  const phone = !/^https?:/i.test(row.phone ?? "") && find_phone_numbers(row.phone).length > 0 ? row.phone : null;
  if (!website && !phone) return null;
  const who_for = row.eligibility_notes?.trim() || null;
  const about = row.description?.trim() || null;
  return {
    id: row.id,
    name: row.name.replace(/[\s★]+$/, "").trim(),
    about: about === who_for ? null : about,
    who_for,
    how_to_apply: row.apply_notes?.trim() || null,
    phone,
    website,
    email: row.email?.trim() || null,
    place: LOCAL_PLACES[row.state_code?.trim().toLowerCase() ?? ""] ?? null,
  };
}

const plain_name = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");
const plain_page = (website: string) => website.toLowerCase().replace(/^https?:\/\/(www\.)?|\/$/g, "");

const takes_one_problem = ({ name, who_for }: SupportEntry, says: RegExp) => says.test(`${name} ${who_for ?? ""}`);

/** Statewide before local, a phone before a website alone, then by name. Nothing is scored. */
function in_order(a: SupportEntry, b: SupportEntry): number {
  return Number(a.place !== null) - Number(b.place !== null)
    || Number(a.phone === null) - Number(b.phone === null)
    || a.name.localeCompare(b.name)
    || a.id - b.id;
}

const place_of = (row: ResourceRow) => row.state_code?.trim().toLowerCase() ?? "";
const ALSO_NATIONWIDE = HELP_KIND_KEYS.flatMap(kind => help_kind(kind).also_nationwide ?? []);

/** The stored entries of one kind that a person could use for this topic, before duplicates and the limit. */
function candidates_for(kind: HelpKindKey, kinds: readonly HelpKindKey[], rows: ResourceRow[]): SupportEntry[] {
  const { category, also_named, starts_the_list, also_nationwide } = help_kind(kind);
  const is_kind = (row: ResourceRow) => new RegExp(category, "i").test(row.category) || (!!also_named && new RegExp(also_named, "i").test(row.name));
  const is_for_kind = (row: ResourceRow) => !ALSO_NATIONWIDE.includes(place_of(row)) || place_of(row) === also_nationwide;
  return rows.filter(row => is_kind(row) && is_for_kind(row)).flatMap(row => to_entry(row) ?? [])
    // The heading says what these offices take. The stored words name only some of it, and some give a time limit nobody checked.
    .map(entry => starts_the_list ? { ...entry, about: null, who_for: null, how_to_apply: null } : entry)
    .filter(entry => kind !== "legal" || LEGAL_SPECIALTIES.every(({ says, needs }) =>
      kinds.includes(needs) || !takes_one_problem(entry, says)));
}

function group_entries(kinds: readonly HelpKindKey[], rows: ResourceRow[]): SupportGroup[] {
  const shown = new Set<string>();
  return kinds.flatMap(kind => {
    const { label, one_per_phone, leads_the_group } = help_kind(kind);
    const leads = (entry: SupportEntry) => Number(!!leads_the_group && new RegExp(leads_the_group, "i").test(entry.name));
    const main_problem = kind === "legal" ? LEGAL_SPECIALTIES.find(({ needs }) => needs === kinds[0]) : undefined;
    const for_main_problem = (entry: SupportEntry) => Number(!!main_problem && takes_one_problem(entry, main_problem.says));
    const candidates = candidates_for(kind, kinds, rows)
      .sort((a, b) => Number(a.place !== null) - Number(b.place !== null)
        || for_main_problem(b) - for_main_problem(a)
        || leads(b) - leads(a)
        || in_order(a, b));
    const names_on_page = new Map<string, Set<string>>();
    for (const { name, phone, website } of candidates) {
      if (phone || !website) continue;
      const page = plain_page(website);
      names_on_page.set(page, (names_on_page.get(page) ?? new Set()).add(plain_name(name)));
    }
    const keys_of = (entry: SupportEntry) => [
      plain_name(entry.name),
      ...(!entry.phone && entry.website ? [plain_page(entry.website)] : []),
      ...(one_per_phone ? find_phone_numbers(entry.phone).map(link => link.href) : []),
    ];
    const also_covers = (entry: SupportEntry) => one_per_phone && entry.website ? [plain_page(entry.website)] : [];
    const seen = new Set(shown);
    const distinct = candidates.filter(entry => {
      if (!entry.phone && entry.website && names_on_page.get(plain_page(entry.website))!.size >= SHARED_PAGE_ENTRIES) return false;
      const keys = keys_of(entry);
      if (keys.some(key => seen.has(key))) return false;
      [...keys, ...also_covers(entry)].forEach(key => seen.add(key));
      return true;
    });
    // The limit never drops an office that takes the topic's main problem in favor of a general one.
    const chosen = new Set([...distinct].sort((a, b) => for_main_problem(b) - for_main_problem(a)).slice(0, ENTRIES_PER_KIND));
    const entries = distinct.filter(entry => chosen.has(entry));
    for (const entry of entries) [...keys_of(entry), ...also_covers(entry)].forEach(key => shown.add(key));
    return entries.length ? [{ label, entries }] : [];
  });
}

const domain_of = (topic: string) => Object.hasOwn(PIPELINE_DOMAIN_MAP, topic) ? PIPELINE_DOMAIN_MAP[topic] : topic;

/** Find Help on the problem that fits the topic, with only its plain name and the state. */
function find_help_for(topic: string, state: case_state | null): string {
  const domain = domain_of(topic);
  const problem = is_find_help_problem(topic) ? topic
    : Object.hasOwn(FIND_HELP_BY_TOPIC, topic) ? FIND_HELP_BY_TOPIC[topic]
    : Object.hasOwn(FIND_HELP_BY_SITUATION, topic) ? FIND_HELP_BY_SITUATION[topic]
      : Object.hasOwn(FIND_HELP_BY_CATEGORY, domain) ? FIND_HELP_BY_CATEGORY[domain] : null;
  const parts = new URLSearchParams({ ...(problem && { problem }), ...(state && { state: state.code }) }).toString();
  return parts ? `/find-help?${parts}` : "/find-help";
}

/** The kinds of help for a topic, or null for a topic we hold no kinds for. */
export function kinds_for(topic: string | null | undefined): readonly HelpKindKey[] | null {
  const key = topic ?? "";
  if (Object.hasOwn(KINDS_BY_TOPIC, key)) return KINDS_BY_TOPIC[key];
  const domain = domain_of(key);
  return Object.hasOwn(KINDS_BY_DOMAIN, domain) ? KINDS_BY_DOMAIN[domain] : null;
}

/** Puts read entries into groups by kind, the state's own apart from nationwide ones. */
export function arrange_help(kinds: readonly HelpKindKey[], rows: ResourceRow[], state: case_state | null = null): Pick<SupportHelp, "start_with" | "state_help" | "federal_help" | "nothing_for" | "unconfirmed_for"> {
  const is_federal = (row: ResourceRow) => [...FEDERAL_SPELLINGS, ...ALSO_NATIONWIDE].includes(place_of(row));
  const state_rows = rows.filter(row => !is_federal(row));
  const missing = kinds.filter(kind => candidates_for(kind, kinds, state_rows).length === 0);
  const is_unconfirmed = (kind: HelpKindKey) => HELD_BACK.some(({ unconfirmed }) => unconfirmed?.kind === kind && unconfirmed.state === state?.code);
  const labels = (some: HelpKindKey[]) => some.map(kind => help_kind(kind).label);
  const state_groups = group_entries(kinds, state_rows);
  const federal_groups = group_entries(kinds, rows.filter(is_federal));
  const first_labels = labels(kinds.filter(kind => help_kind(kind).starts_the_list));
  const is_first = ({ label }: SupportGroup) => first_labels.includes(label);
  const first_of = (groups: SupportGroup[], label: string, place: string | null) =>
    groups.filter(group => group.label === label).flatMap(group => group.entries.map(entry => ({ ...entry, place: entry.place ?? place })));
  return {
    start_with: first_labels.flatMap(label => {
      const entries = [...first_of(federal_groups, label, "the whole country"), ...first_of(state_groups, label, state?.name ?? null)];
      return entries.length ? [{ label, entries }] : [];
    }),
    state_help: state_groups.filter(group => !is_first(group)),
    federal_help: federal_groups.filter(group => !is_first(group)),
    // Counted before duplicates go, so an office shown under one kind isn't called missing under another.
    nothing_for: labels(missing.filter(kind => !is_unconfirmed(kind))),
    unconfirmed_for: labels(missing.filter(is_unconfirmed)),
  };
}

/**
 * Help for a topic in a place, chosen by kind and state alone. What a person
 * wrote in their case never changes it.
 */
export async function find_support(topic: string | null | undefined, state: case_state | null): Promise<SupportHelp> {
  const kinds = kinds_for(topic);
  const base = { topic: topic ?? null, state, find_help_path: find_help_for(topic ?? "", state) };
  if (!kinds) return { ...base, topic_known: false, start_with: [], state_help: [], federal_help: [], nothing_for: [], unconfirmed_for: [] };
  return { ...base, topic_known: true, ...arrange_help(kinds, await read_entries(kinds, state), state) };
}
