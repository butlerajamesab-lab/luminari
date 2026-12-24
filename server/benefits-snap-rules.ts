/**
 * Food help (SNAP) limits for each state and territory.
 *
 * The federal rule and each state's own rule are kept apart, because many
 * states allow more income than the federal rule and don't count savings.
 * Every figure comes from the pages in SOURCES. The maximum amounts and the
 * federal dollar limits run October 1, 2026 to September 30, 2027. Washington's
 * dollar limits run through March 2027 and Oregon's through February 2027.
 */

import type { StateCode } from "./benefits-state-overlays";

export interface RuleSource {
  label: string;
  url: string;
  /** Date of the copy that was read, as YYYY-MM-DD. */
  read_on: string;
}

export interface FoodHelpRule {
  who_qualifies: string;
  income_threshold?: string;
  max_benefit?: string;
  rule_sources: RuleSource[];
}

const SOURCES = {
  federal_rule: { label: "USDA, who can get SNAP", url: "https://www.fna.usda.gov/snap/recipient/eligibility", read_on: "2026-12-23" },
  maximums: { label: "USDA, SNAP amounts", url: "https://www.fna.usda.gov/snap/allotment/cola", read_on: "2026-12-23" },
  state_rules: { label: "USDA, state limits (November 2026)", url: "https://www.fna.usda.gov/snap/broad-based-categorical-eligibility", read_on: "2026-12-21" },
  block_grants: { label: "USDA, territory food programs", url: "https://www.fna.usda.gov/nap/nutrition-assistance-program-block-grants", read_on: "2026-12-03" },
  washington: { label: "Washington DSHS", url: "https://www.dshs.wa.gov/esa/eligibility-z-manual-ea-z/categorical-eligibility-basic-food", read_on: "2026-11-27" },
  oregon: { label: "Oregon ODHS", url: "https://www.oregon.gov/odhs/food/pages/snap.aspx", read_on: "2026-12-23" },
} satisfies Record<string, RuleSource>;

const FEDERAL_SAVINGS = "Countable savings can be up to $3,000, or $4,750 if someone is 60 or older or has a disability.";
const NO_SAVINGS_LIMIT = "Savings and property usually don't count.";
const ASK_ANYWAY = "If someone in your home is 60 or older or has a disability, ask even if your income is higher, because their limits are different. Other rules apply too, so let the food office decide.";
const maximum = (one: number, two: number, area = "") =>
  `Up to $${one} a month for one person, $${two} for two${area} (October 2026 to September 2027). Most people get less, based on income.`;

interface StateLimit {
  income_percent: number;
  savings: string;
}

const limit = (income_percent: number, savings = NO_SAVINGS_LIMIT): StateLimit => ({ income_percent, savings });

/** States USDA lists as setting their own limits. A state that is not here uses the federal rule. */
export const STATE_FOOD_HELP_LIMITS: Partial<Record<StateCode, StateLimit>> = {
  AL: limit(130), AK: limit(200), AZ: limit(200),
  AR: limit(130, "Countable savings can be up to $5,500 for 12 months in a row, once every five years. Outside those months the limit is $3,000, or $4,500 if someone is 60 or older or has a disability."),
  CA: limit(200), CO: limit(200), CT: limit(200), DE: limit(200), DC: limit(200), FL: limit(200),
  GA: limit(130), GU: limit(165), HI: limit(200), IL: limit(165), IA: limit(160), KY: limit(200),
  LA: limit(200, FEDERAL_SAVINGS),
  ME: limit(200), MD: limit(200), MA: limit(200), MI: limit(200), MN: limit(200), MT: limit(200),
  NE: limit(165, "Cash and other savings you can get to quickly can be up to $25,000."),
  NV: limit(200), NH: limit(200), NJ: limit(185), NM: limit(200),
  NC: limit(200), ND: limit(200), OH: limit(130), OK: limit(130), OR: limit(200), PA: limit(200),
  RI: limit(185), SC: limit(130),
  TX: limit(165, "Countable savings can be up to $5,000. One vehicle worth up to $22,000 doesn't count."),
  VT: limit(185), VI: limit(200), VA: limit(200), WA: limit(200), WV: limit(200), WI: limit(200),
};

/** Dollar limits, only where the state's own page gives them. */
const STATE_DOLLARS: Partial<Record<StateCode, { text: string; source: RuleSource }>> = {
  WA: { text: "$2,660 a month for one person, $3,607 for two, through March 2027", source: SOURCES.washington },
  OR: { text: "$2,660 a month for one person, $3,607 for two, through February 2027", source: SOURCES.oregon },
};

const AREA_MAXIMUMS: Partial<Record<StateCode, string>> = {
  AK: maximum(392, 718, " in urban Alaska, and more in rural areas"),
  HI: maximum(496, 910),
  GU: maximum(452, 829),
  VI: maximum(394, 723),
};

const BLOCK_GRANT_TERRITORIES: ReadonlySet<StateCode> = new Set(["PR", "AS", "MP"]);

/** The food help rule for one state or territory, with its sources. */
export function food_help_rule(code: StateCode, name: string): FoodHelpRule {
  if (BLOCK_GRANT_TERRITORIES.has(code)) {
    return {
      who_qualifies: `${name} runs its own food program instead of SNAP, with its own limits and amounts. We haven't confirmed them, so ask the food office.`,
      rule_sources: [SOURCES.block_grants],
    };
  }

  const max_benefit = AREA_MAXIMUMS[code] ?? maximum(306, 562);

  if (code === "NY") {
    return {
      who_qualifies: `New York's rule: income before deductions up to 150% of the federal poverty level if someone works, or 200% if you pay for care of a child or other dependent. ${NO_SAVINGS_LIMIT} Other homes use the federal rule: 130%, with a savings limit. ${ASK_ANYWAY}`,
      income_threshold: "150% or 200% of the federal poverty level (New York's rule), 130% for other homes (federal rule)",
      max_benefit,
      rule_sources: [SOURCES.state_rules, SOURCES.federal_rule, SOURCES.maximums],
    };
  }

  if (code === "AR") {
    const { savings } = STATE_FOOD_HELP_LIMITS.AR!;
    return {
      who_qualifies: `Arkansas's rule: income before deductions up to 165% of the federal poverty level if someone is 60 or older or has a disability, or 130% for other homes. ${savings} Other rules apply too, so let the food office decide.`,
      income_threshold: "165% of the federal poverty level if someone is 60 or older or has a disability, 130% for other homes (Arkansas's rule)",
      max_benefit,
      rule_sources: [SOURCES.state_rules, SOURCES.federal_rule, SOURCES.maximums],
    };
  }

  const state_limit = STATE_FOOD_HELP_LIMITS[code];
  if (!state_limit) {
    return {
      who_qualifies: `${name} uses the federal rule: income before deductions up to 130% of the federal poverty level ($1,729 a month for one person, $2,345 for two). ${FEDERAL_SAVINGS} ${ASK_ANYWAY}`,
      income_threshold: "130% of the federal poverty level (federal rule)",
      max_benefit,
      rule_sources: [SOURCES.state_rules, SOURCES.federal_rule, SOURCES.maximums],
    };
  }

  const dollars = STATE_DOLLARS[code];
  const { income_percent, savings } = state_limit;
  return {
    who_qualifies: `${name}'s rule: income before deductions up to ${income_percent}% of the federal poverty level${dollars ? ` (${dollars.text})` : ""}. ${savings} ${ASK_ANYWAY}`,
    income_threshold: `${income_percent}% of the federal poverty level (${name}'s rule)`,
    max_benefit,
    rule_sources: [...(dollars ? [dollars.source] : []), SOURCES.state_rules, SOURCES.federal_rule, SOURCES.maximums],
  };
}
