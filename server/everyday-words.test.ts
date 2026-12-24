import { describe, expect, it, vi } from "vitest";
import { find_state_in_text } from "../shared/state-in-text";
import { BENEFIT_PROGRAMS, matchBenefits } from "./benefits-navigator";
import { detectState } from "./benefits-state-overlays";
import { claims_in_story, NEEDS, read_everyday_needs } from "./everyday-words";
import { autoDetect, buildSignalProfiles } from "./intake-autodetect";
import { match_catalog_claims, reviewed_claim_catalog } from "./reviewed-claim-references";
import { match_story_to_find_help } from "./story-find-help";

/** The topics stored in public.claim_catalog, read 2026-12-24. The other 27 are the reviewed catalog's own. */
const STORED_TOPICS: ReadonlyArray<[string, string, string, string]> = [
  ["wage_theft", "Wage Theft", "employment", "Employer fails to pay earned wages, including minimum wage violations, unpaid hours, or illegal deductions."],
  ["wrongful_termination", "Wrongful Termination", "employment", "Employer terminates employee in violation of law, contract, or public policy."],
  ["housing_denial", "Housing Denial", "housing", "Applicant denied housing in violation of fair housing laws."],
  ["eviction_unlawful", "Unlawful Eviction", "housing", "Landlord attempts to evict tenant without proper legal process or grounds."],
  ["benefits_denial", "Benefits Denial", "benefits", "Agency denies benefits application without proper legal basis."],
  ["discrimination_employment", "Employment Discrimination", "employment", "Employer treats worker differently based on protected class."],
  ["discrimination_housing", "Housing Discrimination", "housing", "Landlord or housing provider treats applicant/tenant differently based on protected class."],
  ["retaliation_employment", "Employment Retaliation", "employment", "Employer takes adverse action against a worker for asserting rights, reporting violations, or participating in investigations."],
  ["overtime_violation", "Overtime Violation", "employment", "Employer fails to pay legally required overtime premiums for hours worked beyond statutory thresholds."],
  ["misclassification_worker", "Worker Misclassification", "employment", "Worker is incorrectly classified as an independent contractor or exempt employee."],
  ["hostile_work_environment", "Hostile Work Environment", "employment", "Severe or pervasive harassment that creates abusive or unsafe working conditions."],
  ["failure_to_accommodate_disability", "Failure to Accommodate Disability (Employment)", "employment", "Employer fails to provide reasonable accommodations for a worker with a disability."],
  ["retaliatory_eviction", "Retaliatory Eviction", "housing", "Landlord attempts eviction because the tenant exercised legal rights or reported violations."],
  ["habitability_violation", "Habitability Violation", "housing", "Landlord fails to maintain safe, sanitary, or livable housing conditions."],
  ["illegal_rent_increase", "Illegal Rent Increase", "housing", "Landlord raises rent beyond legal limits or without proper notice."],
  ["failure_to_accommodate_disability_housing", "Failure to Accommodate Disability (Housing)", "housing", "Landlord refuses reasonable accommodations or modifications for a tenant with a disability."],
  ["benefits_delay", "Benefits Processing Delay", "benefits", "Agency fails to process an application or renewal within required timelines."],
  ["benefits_underpayment", "Benefits Underpayment", "benefits", "Approved benefits are issued at incorrect or reduced amounts."],
  ["procedural_error_benefits", "Benefits Procedural Error", "benefits", "Agency fails to follow required procedures, notices, or timelines."],
  ["fraudulent_practice", "Fraudulent or Deceptive Practice", "consumer", "Business engages in deceptive, unfair, or misleading conduct."],
  ["contract_breach_service", "Service Contract Breach", "consumer", "Service provider fails to deliver agreed-upon services."],
];
const catalog = [
  ...STORED_TOPICS.map(([claim_type_id, canonical_name, domain, description], index) => ({ id: index + 1, claim_type_id, canonical_name, domain, description })),
  ...reviewed_claim_catalog.claims.map(claim => ({ id: claim.existing_claim_catalog_id, claim_type_id: claim.claim_type_id, canonical_name: claim.canonical_name, domain: claim.domain, description: null })),
];

const benefits = (words: string) => matchBenefits({ situation_text: words }).map(match => match.program.id);
const topics = (words: string) => match_catalog_claims(catalog, words).map(match => match.claim_type);
const first_topic = (words: string) => autoDetect({ combined_text: words }).suggestions[0].pipeline_id;

describe("what people say, on Benefits", () => {
  it.each([
    ["I need food stamps", ["snap"]],
    ["I can't afford food", ["snap"]],
    ["my kids are hungry", ["snap"]],
    ["we ran out of food money", ["snap"]],
    ["I need help with rent", ["section8", "211"]],
    ["I got an eviction notice", ["section8", "211"]],
    ["my heat is shut off", ["liheap"]],
    ["I can't pay my electric bill", ["liheap"]],
    ["I have no health insurance", ["medicaid"]],
    ["I can't afford my medicine", ["medicaid"]],
    ["I need childcare", ["211"]],
    ["my mom needs a nursing home", ["medicaid"]],
    ["I lost my job", ["snap", "medicaid", "tanf"]],
    ["I am disabled and can't work", ["medicaid"]],
    ["SNAP", ["snap"]], ["I need SNAP", ["snap"]], ["I was denied SNAP", ["snap"]], ["LIHEAP", ["liheap"]],
    ["ICE took my husband and we have no income", ["snap", "tanf"]],
    ["there is no food in the house", ["snap"]],
    ["we have no power in our apartment", ["liheap"]],
    ["I am having trouble paying rent", ["section8", "211"]],
    ["I got my tooth pulled and can't pay the dentist", ["medicaid"]],
    ["I can't make rent", ["section8", "211"]],
    ["Can't get food", ["snap"]],
    ["I can't get groceries", ["snap"]],
    ["can't get my medication", ["medicaid"]],
    ["Pregnancy", ["medicaid"]],
    ["pregnant and homeless", ["medicaid", "section8"]],
    ["homeless and pregnant", ["medicaid", "section8"]],
    ["homelessness", ["section8"]],
    ["I got pregnant", ["medicaid"]],
    ["I am not suicidal, I just need help with rent", ["section8", "211"]],
  ])("%s", (words, programs) => {
    const found = benefits(words);
    for (const program of programs) expect(found).toContain(program);
  });

  it.each([
    "I was denied unemployment", "my husband died", "My landlord kept my security deposit", "my car broke down", "I had a bad meal at a restaurant",
    "I had trouble with my doctor", "I can't stand my doctor", "I can't make my doctor listen", "I can't pay attention at the hospital", "no power over my own life", "My power of attorney was cut off", "we have no food allergies", "not enough food at the jail",
    "My school kicked me out", "the bouncer kicked me out", "the store kicked us out because we are black", "The babysitter hurt my kid, need help",
  ])(
    "finds nothing rather than the nearest wrong program: %s", words => { expect(benefits(words)).toEqual([]); });

  it.each([
    "I want to die", "I'm suicidal", "panic attacks", "my husband hits me", "my ex threatened me", "my husband never hits me", "he hit me with his car at a crosswalk",
    "I hurt myself at work", "I can't go on with this lawsuit",
  ])("doesn't react to how a person feels or what was done to them: %s", words => {
    expect(benefits(words)).toEqual([]);
    expect(read_everyday_needs(words)).toEqual([]);
  });

  // Measured on the version before this list. Changing it is a decision about help, not about words.
  const RELEVANT = "Relevant to domestic violence";
  it.each([
    ["domestic violence", [["section8", RELEVANT], ["tanf", RELEVANT], ["national_dv_hotline", RELEVANT]]],
    ...["stalking", "my ex is stalking me", "a stalking protection order"].map(said => [said, [["national_dv_hotline", 'Matches your situation: "stalking"']]] as const),
    ...["crisis", "I am in crisis and need help", "family crisis", "mental health crisis"].map(said => [said, [["211", 'Matches your situation: "crisis"']]] as const),
    ["abuse", [["national_dv_hotline", 'Matches your situation: "abuse"', RELEVANT], ["section8", RELEVANT], ["tanf", RELEVANT]]],
  ])("still shows what it always has for: %s", (words, shown) => {
    expect(matchBenefits({ situation_text: words }).map(match => [match.program.id, ...match.match_reasons])).toEqual(shown);
  });
});

it("still shows New York's emergency help for an emergency, and not for an emergency room", () => {
  const found = (words: string) => matchBenefits({ situation_text: words, state_code: "NY" }).map(match => match.program.id);
  expect(found("I have an emergency")).toEqual(["ny_emergency_assistance"]);
  expect(found("The emergency room sent me a bill")).toEqual([]);
});

describe("what people say, on What to File and Where", () => {
  it.each([
    ["My landlord will not fix the heat or the leak in my apartment", "habitability_violation"],
    ["I got an eviction notice", "eviction_unlawful"],
    ["14 days to pay or move out", "eviction_unlawful"],
    ["My employer did not pay me for my last two weeks", "wage_theft"],
    ["I was fired because of my race", "discrimination_employment"],
    ["SSI denied me", "ben_003_social_security_disability_ssdi_ssi_denial"],
    ["the landlord refused to rent to me because I have kids", "housing_denial"],
    ["The emergency room refused to treat me", "hlt_002_emtala_emergency_medical_treatment"],
    ["The hospital is refusing to treat me because I am uninsured", "hlt_002_emtala_emergency_medical_treatment"],
    ["Landlord won't take my section 8 voucher", "hou_003_source_of_income_discrimination_housing_voucher_section_8"],
    ["My disabled son isn't getting special education services", "edu_001_idea_special_education_rights"],
    ["school won't follow my son's IEP", "edu_001_idea_special_education_rights"],
    ["Insurance denied mental health treatment", "hlt_003_mental_health_parity_violation_mhpaea"],
    ["I was denied SNAP", "ben_002_snap_food_stamps_wrongful_denial_or_termination"],
    ["My landlord shut off my water", "hou_005_illegal_eviction_lockout"],
    ["my landlord kicked me out", "eviction_unlawful"],
  ])("%s", (words, topic) => { expect(topics(words)[0]).toBe(topic); });

  it.each(["My landlord kept my security deposit", "I was denied unemployment", "my hours were cut", "my heat is shut off", "I have mental health problems", "I can't get my medical records", "My school kicked me out", "the bouncer kicked me out", "the store kicked us out because we are black", "ICE took my husband and we have no income"])(
    "one shared word isn't a match: %s", words => { expect(topics(words)).toEqual([]); });

  it("keeps a topic about being turned down for a person who was", () => {
    const voucher = "hou_003_source_of_income_discrimination_housing_voucher_section_8";
    expect(topics("I have a section 8 voucher and my landlord is nice")).not.toContain(voucher);
    for (const refused of [
      "my landlord refused my section 8 voucher",
      "my landlord says they don't have to accept section 8",
      "the landlord said he does not have to take my section 8 voucher",
      "the apartment told me they don't need to accept vouchers",
      "landlord does not use section 8 vouchers",
      "the apartment complex is not on the section 8 program and refused me",
    ]) expect(topics(refused), refused).toContain(voucher);
  });

  it.each(["the hospital didn't help me with my bill", "I didn't see the bill from the hospital", "my landlord does not know I have a section 8 voucher", "I don't have a section 8 voucher and my rent is high", "am not on section 8 and need an apartment", "I'm not on section 8 and need an apartment", "we do not use a section 8 voucher for our apartment", "I don't need a section 8 voucher for my apartment"])(
    "isn't about being turned away: %s", words => { expect(topics(words)).toEqual([]); });

  it.each(["the hospital wouldn't see me", "the emergency room turned my son away", "the ER sent me home", "the hospital refused me treatment", "the hospital won't help my mother"])(
    "is about being turned away: %s", words => { expect(topics(words)).toContain("hlt_002_emtala_emergency_medical_treatment"); });

  it("needs both halves of a phrase that has two", () => {
    expect(topics("there is mold in my car")).toEqual([]);
    expect(topics("there is mold in my apartment")).toEqual(["habitability_violation"]);
    expect(topics("my son has an IEP")).toEqual([]);
  });

  it.each(["housing discrimination refused rent disability", "fired from job wrongful termination discrimination", "disability benefits denied SSDI appeal", "civil rights violation discrimination equal protection"])(
    "the page's own starting button still finds topics: %s", words => { expect(topics(words).length).toBeGreaterThan(0); });
});

describe("what people say, in the intake", () => {
  const suggested = (words: string) => autoDetect({ combined_text: words }).suggestions.map(topic => topic.pipeline_id);

  it.each([
    ["my heat is shut off", "housing"],
    ["I can't afford my medicine", "medicaid"],
    ["I lost my job", "unemployment"],
    ["my husband hits me", "other"],
    ["I want to die", "other"],
  ])("%s", (words, topic) => { expect(first_topic(words)).toBe(topic); });

  it.each([
    ["ICE took my husband and we have no income", "immigration", "benefits"],
    ["14 days to pay or move out", "workplace", "housing"],
    ["The hospital is refusing to treat me because I am uninsured", "medmalpractice", "medicaid"],
    ["I was arrested for sleeping in my car", "policemisconduct", "housing"],
    ["we ran out of food money", "consumer", "snap"],
  ])("keeps its own topic first, and shows the other beside it: %s", (words, own, beside) => {
    expect(first_topic(words)).toBe(own);
    expect(suggested(words)).toContain(beside);
  });

  it("doesn't take a power of attorney for electricity", () => {
    expect(first_topic("My power of attorney was cut off")).toBe("guardianship");
    expect(suggested("My power of attorney was cut off")).not.toContain("housing");
  });

  it("doesn't read needing a nursing home as harm in one", () => {
    expect(suggested("my mom needs a nursing home")).not.toContain("nursing");
    expect(suggested("my mom needs a nursing home")).not.toContain("elderabuse");
    expect(match_story_to_find_help(["my mom needs a nursing home"]).problem).toBeNull();
    for (const harm of ["Mom has bedsores at her nursing home and nobody helps.", "my mom needs a new nursing home because they hit her"]) {
      expect(match_story_to_find_help([harm]).problem, harm).toBe("elder_abuse");
    }
  });

  it("lands every phrase the intake already knew where it landed before", async () => {
    const phrases = new Set<string>();
    for (const profile of buildSignalProfiles().values()) {
      for (const signal of profile.primary_signals) phrases.add(signal.term);
    }
    vi.resetModules();
    vi.doMock("./everyday-words", async original => ({ ...await original<object>(), read_everyday_needs: () => [] }));
    const before = (await import("./intake-autodetect")).autoDetect;
    vi.doUnmock("./everyday-words");
    vi.resetModules();
    const ids = (detect: typeof autoDetect, words: string) => detect({ combined_text: words }).suggestions.map(topic => topic.pipeline_id);
    const moved = [...phrases].filter(phrase => ids(before, phrase)[0] !== ids(autoDetect, phrase)[0]);
    expect(phrases.size).toBeGreaterThan(500);
    expect(moved).toEqual([]);
    // The same holds when an everyday need is said in the same breath.
    const beside_a_need = [...phrases].flatMap(phrase => ["we have no income", "my heat is shut off", "I lost my job"].map(need => `${phrase} and ${need}`))
      .filter(words => ids(before, words)[0] !== "other" && ids(before, words)[0] !== ids(autoDetect, words)[0]);
    expect(beside_a_need).toEqual([]);
  });
});

describe("a state that is also a city", () => {
  it.each([
    ["I lost my job in Washington", "WA"], ["in Washington state", "WA"], ["in Tacoma, Washington", "WA"], ["Tacoma, WA", "WA"], ["I live in Seattle", "WA"], ["Spokane", "WA"],
    ["Washington, DC", "DC"], ["I live in Washington D.C.", "DC"], ["New York City", "NY"], ["I rent a mobile home", null],
  ])("%s", (words, state) => { expect(detectState(words)).toBe(state); });

  it("doesn't choose between two states", () => {
    expect(find_state_in_text(["I moved from Oregon to Ohio"])).toBeNull();
    expect(detectState("I moved from Oregon to Ohio")).toBeNull();
  });
});

it("points only at programs, topics and intake lists that exist", () => {
  const programs = new Set(BENEFIT_PROGRAMS.map(program => program.id));
  const claims = new Set(catalog.map(row => row.claim_type_id));
  const lists = buildSignalProfiles();
  const overlay_programs = new Set(["ny_essential_plan", "mn_minnesotacare", "dc_healthcare_alliance", "tx_ceap", "ca_ihss"]);
  for (const [key, need] of Object.entries(NEEDS)) {
    for (const id of need.programs ?? []) expect(programs.has(id) || overlay_programs.has(id), `${key}: ${id}`).toBe(true);
    for (const id of [...(need.claims ?? []), ...(need.claims_if_refused ?? [])]) expect(claims, key).toContain(id);
    if (need.intake_list) expect(lists.has(need.intake_list), `${key}: ${need.intake_list}`).toBe(true);
  }
});

it("reads a curly apostrophe like a straight one", () => {
  expect(read_everyday_needs("I can\u2019t afford food").map(need => need.key)).toEqual(["food"]);
  expect([...claims_in_story("My employer didn\u2019t pay me").keys()]).toEqual(["wage_theft"]);
});
