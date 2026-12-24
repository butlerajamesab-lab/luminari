import { TRPCError } from "@trpc/server";
import { eq, type SQL } from "drizzle-orm";
import { alertSubscriptions } from "../../drizzle/schema";

/**
 * An alert subscription belongs to the account that made it. That account may
 * change it, and so may an administrator. Nobody else can, whatever id they
 * send. The scope is part of the write itself, so there is no gap between a
 * check and the change.
 */
export const EVERY_OWNER = "every_owner" as const;
export type SubscriptionOwnerScope = typeof EVERY_OWNER | { user_id: string };

export function owner_scope_for(user: { id: number; role: string }): SubscriptionOwnerScope {
  return user.role === "admin" ? EVERY_OWNER : { user_id: user.id.toString() };
}

export function within_owner_scope(scope: SubscriptionOwnerScope): SQL | undefined {
  return scope === EVERY_OWNER ? undefined : eq(alertSubscriptions.userId, scope.user_id);
}

/**
 * The same answer whether the record is missing or belongs to someone else, so
 * the reply never confirms that another person's record exists.
 */
export function require_changed(changed: boolean, message: string): void {
  if (!changed) throw new TRPCError({ code: "NOT_FOUND", message });
}
