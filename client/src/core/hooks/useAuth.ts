import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { trpc } from "@/lib/trpc";
import { useQueryClient } from "@tanstack/react-query";
import { clearPrivateQueryCache } from "@/core/privateQueryCache";
import { clear_browser_private_intake_drafts } from "@/lib/intakeDraftPrivacy";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

export function useAuth(_options?: UseAuthOptions) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === "SIGNED_OUT") {
        clearPrivateQueryCache(queryClient);
        clear_browser_private_intake_drafts();
      }
      setSession(newSession);
      setLoading(false);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [queryClient]);

  // UI role must come from the server-resolved Lighthouse profile, never
  // from the existence of a Supabase session or editable user metadata.
  const auth_identity = trpc.auth.me.useQuery(undefined, {
    enabled: Boolean(session),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    clearPrivateQueryCache(queryClient);
    clear_browser_private_intake_drafts();
    setSession(null);
  }, [queryClient]);

  const state = useMemo(() => ({
    user: session?.user ? {
      id: session.user.id,
      email: session.user.email ?? "",
      name: session.user.email?.split("@")[0] ?? "User",
      role: auth_identity.data?.role ?? "user",
      authenticated: true,
    } : null,
    loading,
    // Signed in, but the server hasn't said yet whether this is the administrator.
    role_loading: Boolean(session) && auth_identity.isLoading,
    error: null,
    isAuthenticated: Boolean(session),
  }), [session, loading, auth_identity.data?.role, auth_identity.isLoading]);

  return {
    ...state,
    refresh: async () => {
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      return state.user;
    },
    logout,
  };
}
