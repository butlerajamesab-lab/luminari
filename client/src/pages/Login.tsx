import { useEffect, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { supabase } from "@/lib/supabase";
import { trpc } from "@/lib/trpc";
import { email_link_failed, email_link_url, is_email_link_return } from "@/lib/sign-up-return";
import { safe_return_to } from "@/lib/shared-session-storage";
import {
  ACCESS_LEVEL_CHOICES,
  access_levels_ui_enabled,
  clear_pending_access_level,
  read_pending_access_level,
  save_pending_access_level,
  type access_level_choice,
} from "@/lib/access-level-choice";
import { PASSWORD_RESET_PATH } from "@/lib/password-reset";

const DEFAULT_MEMBER_PATH = "/welcome";
const DEFAULT_ADMIN_PATH = "/sovereign-control";
const PUBLIC_ENTRY_PATH = "/lighthouse";

function getSafeRedirectPath(fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const redirect = new URLSearchParams(window.location.search).get("redirect");
  // Redirects must remain on the Lighthouse origin.
  if (!redirect || !redirect.startsWith("/") || redirect.startsWith("//") || redirect.includes("\\")) {
    return fallback;
  }
  return redirect;
}

// Another Luminari site (for example kaleidoscope.) sent the person here to
// sign in, and asked to be sent back afterward. Only https addresses under
// the shared domain are honoured.
function get_shared_return_to(): string | null {
  if (typeof window === "undefined") return null;
  return safe_return_to(
    new URLSearchParams(window.location.search).get("return_to"),
    import.meta.env.VITE_LUMINARI_SHARED_SESSION_DOMAIN as string | undefined,
  );
}

function isInteractiveLoginRequested(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("interactive") === "1";
}

function getInitialMode(): "signin" | "signup" {
  if (typeof window === "undefined") return "signin";
  return new URLSearchParams(window.location.search).get("mode") === "signup" ? "signup" : "signin";
}

export default function Login() {
  const [, navigate] = useLocation();
  const interactiveLogin = isInteractiveLoginRequested();
  const utils = trpc.useUtils();
  const [mode, setMode] = useState<"signin" | "signup">(getInitialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const bootstrap = trpc.auth.bootstrap.useMutation();
  // Login plan step 6: off unless the build sets VITE_LIGHTHOUSE_ACCESS_LEVELS=true.
  const show_access_levels = access_levels_ui_enabled(import.meta.env);
  const [access_level, set_access_level_choice] = useState<access_level_choice>("guided");
  const save_access_level = trpc.auth.set_access_level.useMutation();

  useEffect(() => {
    if (!interactiveLogin) {
      navigate(PUBLIC_ENTRY_PATH, { replace: true });
    }
  }, [interactiveLogin, navigate]);

  // Sent here by another Luminari site whose copy of the sign-in had expired:
  // if this browser is still signed in (Supabase refreshes the session on
  // read), go straight back instead of asking for the password again.
  useEffect(() => {
    const return_to_url = get_shared_return_to();
    if (!return_to_url || is_email_link_return(window.location.search)) return;
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) window.location.assign(return_to_url);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const finish_sign_in = async () => {
    // Self-registration is not complete until the owned Lighthouse
    // profile exists. The server derives identity from the verified
    // session and assigns 'user' / 'free' to new profiles.
    const profile = await bootstrap.mutateAsync();
    const pending_level = show_access_levels ? read_pending_access_level() : null;
    if (pending_level) {
      try {
        await save_access_level.mutateAsync({ access_level: pending_level });
        clear_pending_access_level();
      } catch {
        // The account works without it; the choice stays saved for the next sign-in.
      }
    }
    await utils.auth.me.invalidate();
    const return_to_url = get_shared_return_to();
    if (return_to_url) {
      window.location.assign(return_to_url);
      return;
    }
    const fallback = profile.role === "admin" ? DEFAULT_ADMIN_PATH : DEFAULT_MEMBER_PATH;
    navigate(getSafeRedirectPath(fallback), { replace: true });
  };

  // The link in the confirmation email comes back here with a session, so
  // finish setting up the account and go on to the page they came for.
  useEffect(() => {
    if (!is_email_link_return(window.location.search)) return;
    if (email_link_failed(window.location)) {
      setError("That email link has expired or was already used. Try signing in. If that doesn't work, create your account again and we'll send a new link.");
      return;
    }
    let cancelled = false;
    setBusy(true);
    supabase.auth.getSession()
      .then(async ({ data }) => {
        if (cancelled) return;
        if (data.session) await finish_sign_in();
        else setNotice("Sign in with the email and password you just set up.");
      })
      .catch(() => {
        if (!cancelled) setError("Your email link worked, but we couldn't finish signing you in. Please sign in below.");
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
    // Runs once, for the address this page was opened with.
  }, []);

  const changeMode = (nextMode: "signin" | "signup") => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setPassword("");
    setConfirmPassword("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    if (mode === "signup" && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup") {
        // Kept until the first signed-in visit, because email confirmation can come later.
        if (show_access_levels) save_pending_access_level(access_level);
        const { data, error: signupError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: email_link_url(window.location) },
        });
        if (signupError) throw signupError;
        if (!data.session) {
          setNotice("Check your email for a confirmation link, then sign in. If you arrived with an invitation, return to that link after confirming.");
          return;
        }
      } else {
        const { error: signinError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signinError) throw signinError;
      }

      await finish_sign_in();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Account access failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!interactiveLogin) return null;

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-8">
      <form onSubmit={handleSubmit} className="w-full max-w-sm p-8 rounded-xl border border-slate-800 bg-slate-900 space-y-4">
        <h1 className="text-2xl font-bold text-white text-center">Luminari</h1>
        <p className="text-sm text-slate-400 text-center">
          {mode === "signup" ? "Create your free account" : "Sign in to continue"}
        </p>
        {error && <p role="alert" className="text-sm text-red-400 text-center">{error}</p>}
        {notice && <p role="status" className="text-sm text-teal-300 text-center">{notice}</p>}
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Email"
          aria-label="Email"
          className="w-full px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-teal-500"
        />
        <input
          type="password"
          required
          minLength={mode === "signup" ? 8 : undefined}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={mode === "signup" ? "Password (at least 8 characters)" : "Password"}
          aria-label="Password"
          className="w-full px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-teal-500"
        />
        {mode === "signup" && (
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Confirm password"
            aria-label="Confirm password"
            className="w-full px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-teal-500"
          />
        )}
        {mode === "signup" && show_access_levels && (
          <fieldset className="space-y-2 text-left">
            <legend className="text-sm text-slate-300 mb-1">Which describes you?</legend>
            {ACCESS_LEVEL_CHOICES.map((choice) => (
              <label key={choice.value} className="flex items-start gap-2 text-sm text-slate-200">
                <input
                  type="radio"
                  name="access_level"
                  value={choice.value}
                  checked={access_level === choice.value}
                  onChange={() => set_access_level_choice(choice.value)}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">{choice.label}</span>
                  <span className="block text-slate-400">{choice.description}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-medium disabled:opacity-50"
        >
          {busy ? "Please wait..." : mode === "signup" ? "Create Account" : "Sign In"}
        </button>
        {mode === "signin" && (
          <a
            href={`${PASSWORD_RESET_PATH}${window.location.search}`}
            className="block text-sm text-teal-300 hover:text-teal-200 text-center"
          >
            Forgot your password?
          </a>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => changeMode(mode === "signup" ? "signin" : "signup")}
          className="w-full text-sm text-teal-300 hover:text-teal-200 disabled:opacity-50"
        >
          {mode === "signup" ? "Already have an account? Sign In" : "New to Luminari? Create an Account"}
        </button>
        <button
          type="button"
          onClick={() => navigate("/lighthouse")}
          className="w-full text-xs text-slate-400 hover:text-slate-200"
        >
          Explore Lighthouse without signing in
        </button>
      </form>
    </div>
  );
}
