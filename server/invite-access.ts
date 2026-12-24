/** Plans from least to most, in the order the invitation form lists them. */
const PLANS = ["free", "advocacy", "family_advocacy", "analyst", "professional", "enterprise"];

type AccountAccess = { role: string; plan: string };

/**
 * What an account has after accepting an invitation. An invitation can add to
 * an account's role or plan. It never takes either one down.
 */
export function access_after_invite(current: AccountAccess, offered: AccountAccess) {
  const role = offered.role === "admin" ? "admin" : current.role;
  const plan_rank = PLANS.indexOf(current.plan);
  // A plan this list doesn't know is kept as it is.
  const plan = plan_rank >= 0 && PLANS.indexOf(offered.plan) > plan_rank ? offered.plan : current.plan;
  return { role, plan, changed: role !== current.role || plan !== current.plan };
}
