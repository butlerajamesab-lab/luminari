import { httpBatchLink, httpLink, splitLink } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "../../../server/routers";

/** Goes in a lookup's options: useQuery(input, { trpc: ALONE }). */
export const ALONE = { context: { alone: true } };

/**
 * Every call goes out as a POST, lookups included, so what a person types travels in
 * the body and never in the address.
 */
export function trpc_links(fetch: typeof globalThis.fetch, url = "/api/trpc") {
  const options = { url, transformer: superjson, methodOverride: "POST" as const, fetch };
  return [
    // Notifications must NEVER travel in a mixed batch. The server's
    // notification-runtime-trpc-middleware
    // (server/_core/notification-runtime-trpc-middleware.ts) intercepts a
    // tRPC request only when EVERY procedure path in it belongs to
    // `notifications` (paths.every(...)); a mixed batch falls through to
    // the main router, whose legacy notification handlers query quoted
    // camelCase columns (userId, readAt) against the production snake_case
    // tables and fail on PostgreSQL. Notification operations therefore
    // keep the plain single-call link — a notifications-only request is
    // always intercepted, exactly as before batching — and everything else
    // uses the batch link. Do not fold notifications into the batch link.
    //
    // A batch answers only when its slowest lookup does. A page can send one
    // slow lookup by itself with { trpc: ALONE } so the others don't wait for it.
    splitLink<AppRouter>({
      condition(op) {
        return op.context.alone === true || op.path === "notifications" || op.path.startsWith("notifications.");
      },
      true: httpLink<AppRouter>(options),
      false: httpBatchLink<AppRouter>(options),
    }),
  ];
}
