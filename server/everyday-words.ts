/**
 * What a person says they need, read from their own words.
 *
 * Benefits, "What to File and Where" and the intake all read this one list. An
 * entry is a whole phrase and never a single shared word, so "security deposit"
 * is not Social Security and a bad meal is not hunger. When nothing here fits,
 * the answer is nothing, and the page says so.
 */

/** Said when an office turned the person down, or took something away. */
export const REFUSED = /\b(?:den(?:y|ies|ied|ying|ial)|refus\w+|reject\w+|turned (?:me|us|it|him|her|them) down|said no|won'?t (?:cover|pay|approve)|not covered|cut(?: off)?|stopped|reduced|terminated|ended|overpa\w+)\b/;
export const TREATED_UNFAIRLY = /\b(?:discriminat\w*|racis\w*|sexis\w*|harass\w*|pregnan\w*|because (?:of my|i'?m|i am) (?:\w+ )?(?:race|age|sex|gender|religion|disability|disabled|black|asian|latin[oax]|hispanic|native|muslim|jewish|gay|lesbian|trans\w*|a woman|too old|older|accent|national origin|skin colou?r|faith))\b/;
export const PARTNER_DANGER = /\b(?:domestic violence|partner violence|abusive (?:partner|husband|wife|boyfriend|girlfriend|ex)|(?:partner|husband|wife|boyfriend|girlfriend|spouse|ex)(?:,? \w+){0,4} (?:(?:hits?|hitting|beats?|beating|punch\w*|slap\w*|chok\w+|strangl\w+|hurts?|hurting|kill|abus\w+|raped?|rapes)|threaten\w*(?: \w+){0,3}) (?:me|us|my (?:kids?|son|daughter|children))|(?:afraid|scared|terrified) of my (?:partner|husband|wife|boyfriend|girlfriend|spouse|ex)|(?:he|she) (?:hits?|beats?|chok\w+|strangl\w+) me)\b/;

const CANT_PAY = "(?:can't|cannot|can not|cant|couldn't|could not|unable to|not able to|struggl\\w+ to|trouble|hard to|no money (?:for|to)|(?:don't|do not) have (?:the |enough |any )?money (?:for|to))(?: (?:even|really|always))?(?: (?:afford|pay(?:ing)?(?: for)?|cover(?:ing)?|make|making|buy(?:ing)?|get(?:ting)?|keep up with))?(?: to (?:pay(?: for)?|buy|get|fill|see))?";
const ANY_FEW = "(?: [\\w'-]+){0,3}?";
const OFF = "(?:shut|turned|cut|being shut|getting shut)";
const POWER = "(?:heat|heating|power|electric|electricity|gas|lights?|furnace|utilit(?:y|ies))";
const ENERGY_BILL = "(?:electric(?:ity)?|power|gas|heating|heat|energy|utility|light|oil|propane) bills?|utilities";
/** Where the trouble is, when the story says so. */
const AT_WORK = /\b(?:employer|boss|manager|supervisor|coworkers?|jobs?|(?:at|from) work|hired|fired|laid off|promot\w+)\b/;
const AT_HOME = /\b(?:landlord|property manager|tenant|lease|rent\w*|apartment|evict\w*)\b/;
const HOME = "(?:landlord|property manager|tenant|lease|rental|apartment)";
const FOOD = "(?:food|groceries)";
const MEDICINE = "(?:medicines?|medications?|meds|prescriptions?|insulin|inhalers?|doctors?|dentist|hospital|surgery|medical (?:bills?|care)|treatment)";

const words = (...patterns: string[]) => new RegExp(`(?<![\\w'])(?:${patterns.join("|")})(?![\\w'])`);

const SELF_HARM = words(
  "suicid(?:e|al)", "want to die", "wanna die", "kill(?:ing)? (?:myself|himself|herself|themselves)", "end (?:my life|it all)", "hurt(?:ing)? myself", "self[ -]harm(?:ing)?",
  "(?:don't|do not) want to (?:live|be alive|be here|go on)(?: anymore)?", "no reason to live", "(?:can't|cannot) (?:cope|go on)", "mental health crisis", "panic attacks?", "(?:i'm|i am|feel|feeling)(?: \\w+)? (?:hopeless|depressed)",
);
/** Said when someone in care is being hurt or left without help. Needing a care home isn't that. */
export const HURT = /\b(?:abus\w*|neglect\w*|hit|hits|hitting|hurt\w*|bruis\w*|bed ?sores?|steal\w*|stole|stolen|scam\w*|exploit\w*|understaffed|not being cared for|left (?:her|him|them|alone)|money (?:is )?missing|fell|falls)\b/;


const ANY_HOUR = { line: "Someone to talk to, free, at any hour", other: "May help with a place to live or with money" } as const;

type Need = {
  /** Finishes "You wrote about ...". */
  about: string;
  /** Shown in place of that sentence, where naming what the person wrote would tell them how they feel: one for the phone line, one for the other programs. */
  reason?: { line: string; other: string };
  said: RegExp;
  /** Also has to be somewhere in the same story. */
  and?: RegExp;
  /** Programs in the benefits list that are for this. None when it holds none. */
  programs?: readonly string[];
  /** Names the benefits list uses for what happened, so a state's own programs are found too. */
  life_events?: readonly string[];
  /** Topics in the claim catalog that are about this. */
  claims?: readonly string[];
  /** Topics that fit only when an office said no. */
  claims_if_refused?: readonly string[];
  /** The intake's own word list for it, as `topic:list`. */
  intake_list?: string;
};

export const NEEDS: Readonly<Record<string, Need>> = {
  food: {
    about: "food",
    said: words(
      "food stamps?", "ebt", "calfresh", "basic food", "wic", "snap (?:benefits?|application|card|case|office)", "(?:on|for|get|getting|my|lost) snap",
      "food (?:bank|pantry|assistance|help|money)", "hungry(?! for)", "starving", "nothing to eat", "feed (?:my|the|our) (?:kids|children|family|baby|son|daughter)",
      `${CANT_PAY}${ANY_FEW} ${FOOD}`, `(?:out of|low on|no|not enough|without|need|help with|money for)(?: any| more| some)? ${FOOD}`, "(?:out of|no|enough) money(?: left)? for food",
    ),
    programs: ["snap"],
    claims_if_refused: ["ben_002_snap_food_stamps_wrongful_denial_or_termination"],
    intake_list: "snap:snap_denial",
  },
  health_coverage: {
    about: "health coverage",
    said: words(
      "medicaid", "medi-cal", "apple health", "uninsured", "(?:no|without|need|lost|losing|get|afford|have any|don't have)(?: my| our| any| the)? (?:health|medical) (?:insurance|coverage)",
    ),
    programs: ["medicaid", "ny_essential_plan", "mn_minnesotacare", "dc_healthcare_alliance"],
    intake_list: "medicaid:medicaid_denial",
  },
  medicaid_refused: {
    about: "Medicaid",
    said: words("medicaid", "medi-cal", "apple health"),
    claims_if_refused: ["ben_001_medicaid_denial_wrongful_termination_or_reduction"],
  },
  medicine: {
    about: "paying for medicine or care",
    said: words(`${CANT_PAY}${ANY_FEW} ${MEDICINE}`, `(?:help (?:paying|with paying|to pay)(?: for)?|help with)${ANY_FEW} ${MEDICINE}`),
    programs: ["medicaid", "ny_essential_plan", "mn_minnesotacare", "dc_healthcare_alliance"],
    intake_list: "medicaid:medicaid_denial",
  },
  pregnancy: {
    about: "a pregnancy",
    said: words("(?:i'm|i am|she's|she is|(?:wife|girlfriend|daughter|sister|partner) is|months|weeks) pregnant", "prenatal", "expecting a baby", "baby on the way"),
    programs: ["medicaid"],
    life_events: ["pregnancy"],
  },
  rent: {
    about: "rent",
    said: words(
      `(?:help (?:with|paying|to pay)|behind on|late on|owe|short on)${ANY_FEW} rent`, `${CANT_PAY}${ANY_FEW} rent`, "rent (?:help|assistance)", "section 8", "housing voucher", "rent (?:is|got) too high",
    ),
    programs: ["section8", "211"],
    intake_list: "housing:tenant_rights",
  },
  eviction: {
    about: "having to leave your home",
    said: words(
      "evict(?:ed|ion|ing)?", "notice to (?:quit|vacate|leave|move)(?: out)?", "pay(?: rent)? or (?:quit|vacate|leave|move|get out)(?: out)?", "days to (?:move|leave|get out|vacate)(?: out)?",
      "kick(?:ed|ing) (?:me|us|her|him|them) out(?: of (?:my|our|the) (?:home|house|apartment|place))?",
    ),
    programs: ["section8", "211"],
    life_events: ["eviction_notice", "eviction"],
    claims: ["eviction_unlawful"],
    intake_list: "housing:eviction_defense",
  },
  lockout: {
    about: "being locked out",
    said: words("lock(?:ed)? (?:me|us) out(?! of (?:my|the|our) (?:account|phone|car))", "chang(?:ed|ing) the locks"),
    programs: ["211"],
    claims: ["hou_005_illegal_eviction_lockout"],
    intake_list: "housing:eviction_defense",
  },
  homeless: {
    about: "having nowhere to live",
    said: words("homeless", "(?:nowhere|no place|no where) to (?:live|stay|go|sleep)", "(?:sleeping|living|sleep|live) in (?:my|our|a|the) (?:car|van|truck|tent)", "need (?:a )?shelter"),
    programs: ["section8", "211"],
    life_events: ["homelessness"],
    intake_list: "housing:emergency_shelter_access",
  },
  energy: {
    about: "heat, power or an energy bill",
    said: words(
      `${POWER}(?: \\w+){0,3} ${OFF} off`, `${OFF} (?:off )?(?:my|our|the) ${POWER}(?: off)?`, `(?:no|without) (?:heat|power|electricity)`, `shut-?off notice`,
      `${CANT_PAY}${ANY_FEW} (?:${ENERGY_BILL})`, `(?:help (?:with|paying|to pay)|behind on|late on|owe)${ANY_FEW} (?:${ENERGY_BILL})`,
    ),
    programs: ["liheap", "tx_ceap"],
    life_events: ["utility_shutoff_notice"],
    intake_list: "housing:utility_shutoff_abuse",
  },
  water: {
    about: "a water shutoff or bill",
    said: words(`water(?: \\w+){0,3} ${OFF} off`, `${OFF} (?:off )?(?:my|our|the) water(?: off)?`, `${CANT_PAY}${ANY_FEW} water bill`),
    programs: ["211"],
    intake_list: "housing:utility_shutoff_abuse",
  },
  repairs: {
    about: "repairs to a rented home",
    said: words(
      `(?:won't|will not|wont|refus\\w+ to|never|didn't|doesn't|hasn't|haven't|not|ignor\\w+)(?: \\w+){0,2} (?:fix|fixed|repair|repaired|fixing|repairs)`,
      "mold", "bed ?bugs?", "roach(?:es)?", "rats", "leak(?:s|ing)?", "no (?:heat|hot water|running water)", "(?:heat|furnace|toilet|plumbing)(?: \\w+){0,2} (?:broken|broke|out|doesn't work|not working)", "unsafe to live in", "unlivable",
    ),
    and: words(HOME),
    claims: ["habitability_violation"],
    intake_list: "housing:tenant_rights",
  },
  rental_refused: {
    about: "being turned down for a home",
    said: words(
      "(?:refus\\w+|wouldn't|won't) (?:to )?rent (?:to|me|us)", `(?:den(?:ied|ying)|reject\\w+|turned down)(?: \\w+){0,3} (?:rental|apartment|housing) application`, "(?:rental|apartment|housing) application(?: \\w+){0,2} (?:denied|rejected|turned down)",
    ),
    claims: ["housing_denial"],
  },
  rent_raised: {
    about: "a rent increase",
    said: words("rais(?:ed|es|ing)(?: \\w+){0,2} rent", "rent (?:increase|went up|is going up|hike)"),
    claims: ["illegal_rent_increase"],
    intake_list: "housing:tenant_rights",
  },
  job_loss: {
    about: "losing work",
    said: words("(?:lost|losing|lose) (?:my|his|her|our|their) jobs?", "laid off", "out of work", "unemployed", "no income"),
    life_events: ["job_loss"],
    intake_list: "unemployment:unemployment_benefits",
  },
  // Why someone was fired decides the intake's topic, so this one leaves that to the intake.
  fired: {
    about: "losing work",
    said: words("(?:got|was|been|i'm|just|me) fired", "fired me", "(?:was|been|got) let go"),
    life_events: ["job_loss"],
  },
  unfair_at_work: {
    about: "being treated unfairly at work",
    said: TREATED_UNFAIRLY,
    and: AT_WORK,
    claims: ["discrimination_employment"],
  },
  less_work: {
    about: "earning less",
    said: words("hours (?:were|got|are being|have been|being)? ?(?:cut|reduced)", "(?:cut|reduced|lost)(?: \\w+){0,2} hours", "(?:pay|income|wages) (?:was|were|got|has been) (?:cut|reduced)", "took a pay cut"),
    life_events: ["income_reduction"],
    intake_list: "workplace:wage_theft",
  },
  unpaid_wages: {
    about: "pay you're owed",
    said: words(
      "wage theft", "unpaid (?:wages|overtime|hours|work)", "off the clock", "less than minimum wage", "(?:stole|stealing|withh(?:e|o)ld\\w*|kept|keeps|keeping) my (?:wages|pay|tips|paycheck|last check|last paycheck)",
      "(?:didn't|doesn't|hasn't|haven't|won't|never|not|refus\\w+ to)(?: \\w+){0,2} (?:pay|paid|paying)(?: me)?(?: (?:my|for my|for the|for))? ?(?:wages|overtime|hours|last (?:pay)?check|paycheck|work)",
      "(?:employer|boss|manager|company)(?: \\w+){0,2} (?:not|didn't|doesn't|hasn't|haven't|won't|never|refus\\w+ to)(?: \\w+){0,2} (?:pay|paid) (?:me|us)",
    ),
    claims: ["wage_theft"],
    intake_list: "workplace:wage_theft",
  },
  cash: {
    about: "money to live on",
    said: words("cash (?:assistance|aid)", "tanf", "welfare benefits", "on welfare", "no money", `${CANT_PAY}${ANY_FEW} (?:my |the |our )?bills`),
    programs: ["tanf"],
    intake_list: "benefits:public_assistance_dispute",
  },
  disability: {
    about: "a disability",
    said: words("(?:i'm|i am|he's|he is|she's|she is|husband is|wife is|son is|daughter is|became|now) disabled", "disability (?:benefits?|check|payments?)", "ssdi", "ssi", "(?:sick|hurt|injured|disabled)(?: \\w+){0,3} can't work"),
    programs: ["medicaid"],
    life_events: ["disability_onset"],
    claims_if_refused: ["ben_003_social_security_disability_ssdi_ssi_denial"],
    intake_list: "disability:social_security_disability",
  },
  long_term_care: {
    about: "care for someone who can't manage alone",
    said: words(
      `(?:need|needs|needing|find|looking for|pay for|paying for|afford|go into|move into|going into)${ANY_FEW} (?:nursing home|assisted living|memory care|home care|in-home care|caregiver|long-?term care)`,
      "can't (?:live alone|care for (?:himself|herself|themselves|themself))",
    ),
    programs: ["medicaid", "ca_ihss"],
    intake_list: "eldercare:eldercare",
  },
  childcare: {
    about: "childcare",
    said: words("child ?care", "day ?care", "baby ?sitter"),
    and: words("need", "find", "looking for", "afford", "pay", "paying", "help", "no", "cost"),
    programs: ["211"],
  },
  new_baby: { about: "a new baby", said: words("new baby", "newborn", "just had (?:a|our|my) baby"), life_events: ["new_baby"] },
  divorce: { about: "a divorce", said: words("divorc(?:e|ed|ing)", "separated from my (?:husband|wife|spouse|partner)"), life_events: ["divorce"] },
  partner_danger: {
    about: "someone hurting or threatening you",
    reason: ANY_HOUR,
    said: PARTNER_DANGER,
    programs: ["national_dv_hotline"],
    life_events: ["domestic_violence"],
    intake_list: "vulnerable:domestic_violence",
  },
  self_harm: {
    about: "a hard time",
    reason: ANY_HOUR,
    said: SELF_HARM,
    programs: ["988_lifeline"],
  },
};

export type NeedKey = keyof typeof NEEDS;
export type FoundNeed = Omit<Need, "said" | "and"> & { key: NeedKey; words: string; refused: boolean };

const plain = (story: string) => story.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();

/** What the person said they need, in the order of the list above. Empty when nothing clearly fits. */
export function read_everyday_needs(story: string): FoundNeed[] {
  const text = plain(story);
  const refused = REFUSED.test(text);
  return (Object.entries(NEEDS) as Array<[NeedKey, Need]>).flatMap(([key, { said, and, ...need }]) => {
    const found = said.exec(text);
    return found && (!and || and.test(text)) ? [{ ...need, key, words: found[0], refused }] : [];
  });
}

/** True when the story is plainly about work, or plainly about a home, and the topic is the other one. */
export function is_the_other_setting(story: string, topic_domain: string): boolean {
  const text = plain(story);
  const [work, home] = [AT_WORK.test(text), AT_HOME.test(text)];
  const domain = topic_domain.toLowerCase();
  return (domain === "housing" && work && !home) || (domain === "employment" && home && !work);
}

/** Catalog topics the person's words are about, each with the words that say so. */
export function claims_in_story(story: string): Map<string, string> {
  const claims = new Map<string, string>();
  for (const need of read_everyday_needs(story)) {
    for (const claim of [...(need.claims ?? []), ...(need.refused ? need.claims_if_refused ?? [] : [])]) {
      if (!claims.has(claim)) claims.set(claim, need.words);
    }
  }
  return claims;
}
