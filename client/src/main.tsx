import { AccountNeededNotice } from "@/components/AccountNeededNotice";
import { forget_sign_in_refusal, note_api_refusal } from "@/lib/api-refusal";
import { should_forward_session } from "@/lib/session-forwarding";
import { trpc } from "@/lib/trpc";
import { supabase } from "@/lib/supabase";
import { front_door_redirect } from "@/lib/front-door";
import { UNAUTHED_ERR_MSG } from '@shared/const';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, httpLink, splitLink, TRPCClientError } from "@trpc/client";
import { createRoot } from "react-dom/client";
import type { ComponentType } from "react";
import superjson from "superjson";
import { getLoginUrl } from "./const";
import { ClickToReadProvider } from "./contexts/ClickToReadContext";
import { CivicGenomeExportDock } from "./components/civic-genome/CivicGenomeExportDock";
import "./index.css";

async function loadRuntimeApp(): Promise<ComponentType> {
  const pathname = window.location.pathname;
  if (pathname === "/civic-genome" || pathname.startsWith("/civic-genome/")) {
    return (await import("./CivicGenomePublicApp")).default;
  }
  if (pathname === "/docket" || pathname.startsWith("/docket/")) {
    return (await import("./DocketPublicApp")).default;
  }
  return (await import("./App")).default;
}

function is_non_retryable_runtime_error(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return [
    "timeout exceeded when trying to connect",
    "pool acquire timed out",
    "pool is saturated",
    "application_pool_saturated",
    "request timed out",
  ].some(fragment => message.includes(fragment));
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        // Don't retry on cancel errors or auth errors
        if (error instanceof TRPCClientError) {
          if (error.message === UNAUTHED_ERR_MSG) return false;
          if (error.message?.includes('cancel')) return false;
        }
        // Replaying database saturation multiplies pressure on the same pool
        // and keeps read-only screens in a misleading loading state. Surface
        // the first bounded failure and let the user retry deliberately.
        if (is_non_retryable_runtime_error(error)) return false;
        return failureCount < 2;
      },
      staleTime: 60000,
    },
    mutations: {
      retry: false,
    },
  },
});

// Suppress benign AbortError / cancel errors from crashing the app
window.addEventListener('error', (event) => {
  if (event.error?.message?.includes('cancel') || event.error?.name === 'AbortError') {
    event.preventDefault();
    console.warn('[Suppressed] Benign abort/cancel error:', event.error?.message);
  }
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  if (reason?.message?.includes('cancel') || reason?.name === 'AbortError' || reason?.message?.includes('aborted')) {
    event.preventDefault();
    console.warn('[Suppressed] Benign unhandled rejection:', reason?.message);
  }
});

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (typeof window === "undefined" || window.location.pathname === "/login") return;

  const message = error instanceof Error ? error.message : String(error);
  const isUnauthorized =
    message === UNAUTHED_ERR_MSG ||
    message.includes("UNAUTHORIZED") ||
    message.includes("Unauthorized");

  if (isUnauthorized) window.location.assign(getLoginUrl());
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    // Public browsing must remain on the requested route when a private read is
    // unavailable. The page can render its shell/empty state without exposing
    // the protected record or turning a background query into a login wall.
    // Don't log cancel/abort errors as they're benign
    if (error?.message?.includes('cancel') || error?.name === 'AbortError') return;
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    // Don't log cancel/abort errors as they're benign
    if (error?.message?.includes('cancel') || error?.name === 'AbortError') return;
    console.error("[API Mutation Error]", error);
  }
});

// Helper: get a fresh Supabase session token, refreshing if expiring soon
async function with_timeout<T>(promise: Promise<T>, timeout_ms: number, label: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeout_promise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(`${label} timed out after ${timeout_ms}ms`)), timeout_ms);
  });
  try {
    return await Promise.race([promise, timeout_promise]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function getFreshSessionToken(): Promise<string | null> {
  try {
    const { data: sessionData } = await with_timeout(
      supabase.auth.getSession(),
      3_000,
      "Supabase session lookup",
    );
    const token = sessionData.session?.access_token ?? null;

    if (!token) {
      console.warn('[AUTH] No active Supabase session — user may need to log in again');
      return null;
    }

    // Proactively refresh if token expires within 60 seconds
    const expiresAt = sessionData.session?.expires_at;
    const nowSecs = Math.floor(Date.now() / 1000);
    if (expiresAt && expiresAt - nowSecs < 60) {
      console.log('[AUTH] Token expiring soon, refreshing...');
      const { data: refreshData, error } = await with_timeout(
        supabase.auth.refreshSession(),
        5_000,
        "Supabase session refresh",
      );
      if (error) {
        console.warn('[AUTH] Session refresh failed:', error.message);
        return token; // Fall back to existing token
      }
      return refreshData.session?.access_token ?? token;
    }

    return token;
  } catch (err) {
    console.warn('[AUTH] Error getting session token:', err);
    return null;
  }
}

/**
 * Plain same-origin fetches do not pass through the tRPC link. The whole /api
 * surface is behind the invite-only gate, so forward the same Supabase session
 * header on every same-origin /api request. Never attach the token to another
 * origin (see should_forward_session).
 */
const nativeFetch = globalThis.fetch.bind(globalThis);

supabase.auth.onAuthStateChange(event => {
  if (event === "SIGNED_IN") forget_sign_in_refusal();
});

function shouldForwardSupabaseSession(input: RequestInfo | URL): boolean {
  return should_forward_session(input, window.location.origin);
}

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (!shouldForwardSupabaseSession(input)) {
    return nativeFetch(input, init);
  }

  // The visitor can move to another page while this is pending.
  const requesting_pathname = window.location.pathname;
  // A Request input carries its own headers; keep them unless init overrides.
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (!headers.has("x-lighthouse-supabase-session")) {
    const sessionToken = await getFreshSessionToken();
    if (sessionToken) headers.set("x-lighthouse-supabase-session", sessionToken);
  }

  const response = await nativeFetch(input, {
    ...(init ?? {}),
    headers,
    credentials: "include",
  });
  void note_api_refusal(response, requesting_pathname);
  return response;
};

/**
 * Shared fetch for both tRPC links below: attaches the Supabase session
 * header the invite gate requires, and bounds the long-running runtime
 * reads (civicGenome.*, uploadSessions.getActive) with a 12 s timeout.
 */
async function trpcSessionFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const sessionToken = await getFreshSessionToken();

  if (sessionToken) {
    headers.set("x-lighthouse-supabase-session", sessionToken);
  } else {
    console.warn('[AUTH] tRPC call proceeding without auth token — expect 10001 if route is protected');
  }

  const request_url = typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
  const bounded_runtime_read = request_url.includes("civicGenome.")
    || request_url.includes("uploadSessions.getActive");
  if (!bounded_runtime_read) {
    return globalThis.fetch(input, {
      ...(init ?? {}),
      headers,
      credentials: "include",
    });
  }

  const controller = new AbortController();
  const upstream_signal = init?.signal;
  const forward_abort = () => controller.abort(upstream_signal?.reason);
  if (upstream_signal?.aborted) forward_abort();
  else upstream_signal?.addEventListener("abort", forward_abort, { once: true });
  const timeout = setTimeout(() => {
    controller.abort(new Error("Lighthouse request timed out after 12000ms"));
  }, 12_000);

  try {
    return await globalThis.fetch(input, {
      ...(init ?? {}),
      headers,
      credentials: "include",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
    upstream_signal?.removeEventListener("abort", forward_abort);
  }
}

const trpcClient = trpc.createClient({
  links: [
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
    splitLink({
      condition(op) {
        return op.path === "notifications" || op.path.startsWith("notifications.");
      },
      true: httpLink({
        url: "/api/trpc",
        transformer: superjson,
        fetch: trpcSessionFetch,
      }),
      false: httpBatchLink({
        url: "/api/trpc",
        transformer: superjson,
        fetch: trpcSessionFetch,
      }),
    }),
  ],
});

function AppWithProviders({ RuntimeApp }: { RuntimeApp: ComponentType }) {
  return (
    <QueryClientProvider client={queryClient}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <ClickToReadProvider>
          <AccountNeededNotice />
          <RuntimeApp />
          <CivicGenomeExportDock />
        </ClickToReadProvider>
      </trpc.Provider>
    </QueryClientProvider>
  );
}

async function bootstrap() {
  const front_door = await front_door_redirect(
    import.meta.env,
    window.location.pathname,
    async () => Boolean((await getFreshSessionToken()) ?? null),
    () => getLoginUrl(),
  );
  if (front_door) {
    window.location.replace(front_door);
    return;
  }
  const RuntimeApp = await loadRuntimeApp();
  createRoot(document.getElementById("root")!).render(<AppWithProviders RuntimeApp={RuntimeApp} />);
}

bootstrap().catch(error => {
  console.error("[Bootstrap] Failed to load Luminari application shell", error);
});
