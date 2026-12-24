import catalog from "./config/reviewed-claim-barrier-catalog.json";
import { claims_in_story, is_the_other_setting, REFUSED } from "./everyday-words";

/** A manually reviewed source-placement artifact, never canonical legal truth. */
export const reviewed_claim_catalog = catalog;

export type claim_catalog_row = {
  id: number;
  claim_type_id: string;
  canonical_name: string;
  domain: string;
  description: string | null;
};

function normalized_words(value: string): string {
  return value.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function get_reviewed_claim_reference(claim_type: string) {
  // Source labels are accepted explicitly; no fuzzy identity resolution.
  return catalog.claims.find(row => row.claim_type_id === claim_type || row.source_claim_id === claim_type) ?? null;
}

/** Words so common in these topics that they say nothing about which one fits. */
const COMMON_WORDS = new Set([
  "landlord", "tenant", "housing", "rent", "rental", "employer", "employee", "worker", "work", "employment", "agency", "state", "local", "government", "public", "federal",
  "denied", "denial", "benefit", "benefits", "security", "social", "hours", "health", "healthcare", "medical", "insurance", "hospital", "school", "leave", "fired", "complained", "reported",
  "legal", "law", "laws", "proper", "without", "fails", "failure", "treats", "based", "pay", "paid", "conditions", "notice", "application", "takes", "action", "required", "including",
  "wrongful", "illegal", "unlawful", "violation", "violations", "other", "with", "from", "that", "service", "services", "business", "provider", "because", "refused", "refuses", "applicant", "attempts", "terms", "language", "english", "color", "utilities",
]);
/** Phrases that name a program or a condition, not what went wrong. */
const COMMON_PHRASES = new Set(["mental health", "section 8", "social security", "food stamps", "disability benefits", "special education", "substance use"]);
/** Topics about being turned down. They fit only when the person says so. */
const ONLY_IF_REFUSED = /^ben_00[123]_|^hou_003_|^benefits_denial$|^housing_denial$/;

const word_root = (word: string) => word.length > 5 ? word.replace(/(?:ations?|ating|ated|ates?|ions?|ing|ed|es|s)$/, "") : word.replace(/s$/, "");

/**
 * Topics the description is about. It takes a whole phrase, or two shared words
 * of which one is particular to the topic. One shared word is not a match, and
 * no match is a real answer.
 */
export function match_catalog_claims(rows: claim_catalog_row[], problem_description: string, category?: string) {
  const query = normalized_words(problem_description.replace(/['\u2018\u2019]/g, ""));
  const query_words = [...new Set(query.split(" ").filter(word => word.length > 3))];
  const normalized_category = category ? normalized_words(category) : null;
  const in_story = claims_in_story(problem_description);
  const refused = REFUSED.test(problem_description.toLowerCase().replace(/\u2019/g, "'"));
  return rows.flatMap(row => {
    const reference = get_reviewed_claim_reference(row.claim_type_id);
    const said = in_story.get(row.claim_type_id);
    if (!said && is_the_other_setting(problem_description, row.domain)) return [];
    if (!said && !refused && ONLY_IF_REFUSED.test(row.claim_type_id)) return [];
    // A reviewed topic's stored description lists agencies and limits, not what happened.
    const terms = reference?.search_terms ?? [];
    const topic_words = new Set(normalized_words([row.canonical_name, ...terms.filter(term => !term.includes(" ")), reference ? null : row.description]
      .filter(Boolean).join(" ")).split(" ").map(word_root));
    const phrases = terms.filter(term => term.includes(" ") && (` ${query} `).includes(` ${normalized_words(term)} `));
    const shared_words = query_words.filter(word => topic_words.has(word_root(word)) && !phrases.some(phrase => phrase.split(" ").includes(word)));
    const particular = shared_words.filter(word => !COMMON_WORDS.has(word)).length;
    const telling_phrases = phrases.filter(phrase => !COMMON_PHRASES.has(phrase)).length;
    const fits = said !== undefined || telling_phrases > 0 || (particular > 0 && shared_words.length + phrases.length > 1);
    // Jurisdiction must never create a match or imply legal coverage.
    if (!fits) return [];
    const relevance_score = (said ? 10 : 0) + phrases.length * 2 + shared_words.length;
    const category_matches = normalized_category === null ? null : normalized_words(row.domain) === normalized_category;
    return [{
      id: row.id, claim_type: row.claim_type_id, canonical_name: row.canonical_name, domain: row.domain,
      source_claim_id: reference?.source_claim_id ?? null,
      source_reference_available: reference !== null,
      relevance_score, matched_keywords: said ? [said] : [...phrases, ...shared_words], category_matches,
      case_applicability: "not_assessed" as const,
      legal_verification: "unverified" as const,
    }];
  }).sort((a,b) => b.relevance_score - a.relevance_score || Number(b.category_matches) - Number(a.category_matches) || a.claim_type.localeCompare(b.claim_type));
}

export function reviewed_barrier_references(claim_type?: string) {
  const claim = claim_type ? get_reviewed_claim_reference(claim_type) : null;
  const rows = claim_type ? catalog.barriers.filter(row => claim && row.related_source_claim_ids.includes(claim.source_claim_id)) : catalog.barriers;
  return rows.map(row => ({
    id: row.barrier_id, barrier_id: row.barrier_id, name: row.name,
    barrier_type: "source_catalog_reference", description: row.description.text,
    severity: row.source_severity, source_spans: row.source_spans,
    impact_reference: row.impact_reference, mitigation_reference: row.mitigation_reference,
    applicability_questions: row.applicability_questions,
    related_claims: catalog.claims.filter(claim => row.related_source_claim_ids.includes(claim.source_claim_id)).map(claim => ({
      source_claim_id: claim.source_claim_id, claim_type: claim.claim_type_id, canonical_name: claim.canonical_name,
    })),
    legal_verification: "unverified" as const, case_applicability: "not_assessed" as const,
    relationship_status: row.relationship_status,
    automatic_legal_actions_allowed: false,
  }));
}

export function reviewed_source_context() {
  return { source: catalog.source, review_issues: catalog.review_issues, legal_verification: "unverified" as const,
    case_applicability: "not_assessed" as const, automatic_legal_actions_allowed: false };
}

export function reviewed_proof_reference_issue(claim_type: string, domain: string | null) {
  const observed_issues: Record<string, string> = {
    "SSDI_Denial:unemployment": "The inspected source describes unemployment proceedings, not Social Security disability proof.",
    "Medicaid_Wrongful_Denial:food_nutrition": "The inspected source describes food-benefit proceedings, not Medicaid proof.",
    "Housing_Discrimination_FHA:housing": "The inspected source lists administrative eligibility and compliance rather than the asserted FHA discrimination elements.",
  };
  return observed_issues[`${claim_type}:${domain}`] ?? null;
}
