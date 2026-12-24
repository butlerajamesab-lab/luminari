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

type StoredInvite = { invite_status: string; expires_at: number | string; use_count: number; max_uses: number };

/** Whether an invitation can still be used. */
export function invite_is_open(invite: StoredInvite | null | undefined): invite is StoredInvite {
  return !!invite && invite.invite_status === "active" && Number(invite.expires_at) > Date.now() && Number(invite.use_count) < Number(invite.max_uses);
}
