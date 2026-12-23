/**
 * Connects a typed story to Find Help. The intake's own matcher picks the
 * topic; a topic covers more than one kind of trouble, so the story must also
 * say the thing that problem's steps are about. Otherwise the person is asked.
 */
import { autoDetect } from "./intake-autodetect";
import { FIND_HELP_BY_SITUATION, type FindHelpProblemKey, type StoryFindHelp } from "../shared/find-help";
import { find_state_in_text } from "../shared/state-in-text";

const REFUSED = /\b(?:den(?:y|ies|ied|ying|ial)|refus\w+|reject\w+|turned (?:me|us|it|him|her|them) down|said no|won'?t (?:cover|pay|approve)|not covered|cut(?: off)?|stopped|reduced|terminated|ended|overpa\w+)\b/;
const OTHER_INSURANCE = /\b(?:car|auto|vehicle|home ?owner'?s?|home|renter'?s?|flood|fire|life|travel|pet) insurance\b/;
const HEALTH_CARE = /\b(?:health|medical|medicine|medication|prescription|doctor|hospital|surgery|treatment|therapy|mri|scan|specialist|prior auth\w*)\b/;
const HOME_TROUBLE = /\b(?:landlord|evict\w*|tenant|lease|rent|rental|renting|apartment|lock(?:ed)? (?:me|us) out|lockout)\b/;
const OTHER_HOUSING = /\b(?:foreclos\w*|mortgage|refused to rent|wouldn'?t rent|won'?t rent to|fair housing|housing discrimination|short.term rental|airbnb|security deposit|(?:car|truck|vehicle|equipment) (?:lease|rental)|repossess\w*)\b/;
const HURT = /\b(?:abus\w*|neglect\w*|hit|hits|hitting|hurt\w*|bruis\w*|bed ?sores?|steal\w*|stole|stolen|scam\w*|exploit\w*|understaffed|not being cared for|left (?:her|him|them|alone)|money (?:is )?missing|fell|falls)\b/;
const UNPAID = /\b(?:wage theft|unpaid (?:wages|overtime|hours|work)|owes? me|off the clock|(?:stole|stealing|withh(?:e|o)ld\w*|kept|keeps|keeping) my (?:wages|pay|tips|paycheck|last check)|(?:never|not|didn'?t|doesn'?t|hasn'?t|haven'?t|won'?t|refus\w+ to|without|wasn'?t|isn'?t)(?: \w+){0,2} (?:pay|paid|paying|overtime|wages|paycheck|minimum wage)|less than minimum wage)\b/;
const TREATED_UNFAIRLY = /\b(?:discriminat\w*|racis\w*|sexis\w*|harass\w*|pregnan\w*|because (?:of my|i'?m|i am) (?:\w+ )?(?:race|age|sex|gender|religion|disability|disabled|black|asian|latin[oax]|hispanic|native|muslim|jewish|gay|lesbian|trans\w*|a woman|too old|older|accent|national origin|skin colou?r|faith))\b/;
const PARTNER_DANGER = /\b(?:domestic violence|partner violence|abusive (?:partner|husband|wife|boyfriend|girlfriend|ex)|(?:partner|husband|wife|boyfriend|girlfriend|spouse|ex)(?:,? \w+){0,4} (?:(?:hits?|hitting|beats?|beating|punch\w*|slap\w*|chok\w+|strangl\w+|hurts?|hurting|kill|abus\w+|raped?|rapes)|threaten\w*(?: \w+){0,3}) (?:me|us|my (?:kids?|son|daughter|children))|(?:afraid|scared|terrified) of my (?:partner|husband|wife|boyfriend|girlfriend|spouse|ex)|(?:he|she) (?:hits?|beats?|chok\w+|strangl\w+) me)\b/;

type StoryTest = (text: string) => FindHelpProblemKey | null;

const HOUSING: StoryTest = text => HOME_TROUBLE.test(text) && !OTHER_HOUSING.test(text) ? "housing_violation" : null;
const BENEFITS: StoryTest = text => REFUSED.test(text) ? "benefits_denial" : null;
const ELDER: StoryTest = text => HURT.test(text) ? "elder_abuse" : null;

const PROBLEM_BY_TOPIC: Readonly<Record<string, StoryTest>> = {
  housing: HOUSING,
  snap: BENEFITS,
  medicaid: BENEFITS,
  unemployment: BENEFITS,
  benefits: BENEFITS,
  insurance: text => REFUSED.test(text) && HEALTH_CARE.test(text) && !OTHER_INSURANCE.test(text) ? "insurance_denial" : null,
  elderabuse: ELDER,
  nursing: ELDER,
  workplace: text => {
    const unpaid = UNPAID.test(text);
    if (unpaid === TREATED_UNFAIRLY.test(text)) return null;
    return unpaid ? "wage_theft" : "employment_discrimination";
  },
};

export function match_story_to_find_help(statements: readonly string[], situation?: string): StoryFindHelp {
  const text = statements.join("\n").toLowerCase().replace(/[\u2018\u2019]/g, "'");
  // Someone who picked a problem before typing has already said what it is.
  const picked = situation && Object.hasOwn(FIND_HELP_BY_SITUATION, situation) ? FIND_HELP_BY_SITUATION[situation] : null;
  const [first, second] = autoDetect({ combined_text: text }).suggestions;
  const topic_problem = (topic?: { pipeline_id: string }) =>
    topic && Object.hasOwn(PROBLEM_BY_TOPIC, topic.pipeline_id) ? PROBLEM_BY_TOPIC[topic.pipeline_id](text) : null;
  const problem = topic_problem(first);
  // Two problems that fit equally well are the person's to choose between.
  const other_problem = second?.confidence === first?.confidence ? topic_problem(second) : null;
  const tied = other_problem !== null && other_problem !== problem;
  return {
    problem: picked ?? (tied ? null : problem),
    state_code: find_state_in_text(statements),
    partner_danger: PARTNER_DANGER.test(text),
  };
}
