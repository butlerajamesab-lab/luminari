/**
 * A review's results are kept in the case it reviewed and nowhere else.
 * Domain 1 stopped growing on this date, the day the change went live. Its
 * earlier rows are kept, so the count is a fixed total and not a live one.
 */
export const DOMAIN_1_STOPPED_COUNTING_ON = "December 24, 2026";

export const DOMAIN_1_STOPPED_COUNTING_NOTE =
  `This count stopped on ${DOMAIN_1_STOPPED_COUNTING_ON}. Results from a person's review now stay in that person's own case, so nothing new is added here.`;

export const REVIEW_RESULTS_STAY_NOTE =
  "The results of a review stay in this case. Nothing is copied anywhere else.";
