import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { is_reset_email_return, reset_email_url, reset_link_failed, sign_in_url } from "@/lib/password-reset";

type reset_step = "ask" | "sent" | "checking" | "choose" | "done";

const INPUT_CLASS = "w-full px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-teal-500";
const BUTTON_CLASS = "block w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-center font-medium disabled:opacity-50";
const LINK_EXPIRED = "That email link has expired or was already used. Enter your email and we'll send a new one.";

const TITLES: Record<reset_step, string> = {
  ask: "Reset your password",
  sent: "Check your email",
  checking: "Opening your email link",
  choose: "Choose a new password",
  done: "Your password is changed",
};

export default function PasswordReset() {
  const [step, set_step] = useState<reset_step>(() => is_reset_email_return(window.location.search) ? "checking" : "ask");
  const [email, set_email] = useState("");
  const [password, set_password] = useState("");
  const [confirm_password, set_confirm_password] = useState("");
  const [busy, set_busy] = useState(false);
  const [error, set_error] = useState<string | null>(null);
  const [signed_out, set_signed_out] = useState(false);
  const [back_to_sign_in] = useState(() => sign_in_url(window.location.search));

  // The email link signs the person in just long enough to choose a password.
  useEffect(() => {
    if (!is_reset_email_return(window.location.search)) return;
    let cancelled = false;
    const ask_again = () => {
      set_error(LINK_EXPIRED);
      set_step("ask");
    };
    if (reset_link_failed(window.location)) {
      ask_again();
      return;
    }
    // A link that fails leaves any earlier sign-in in place, which could be a
    // different account. Only a link that opened cleanly may change a password.
    supabase.auth.initialize()
      .then(({ error: link_error }) => {
        if (link_error) throw link_error;
        return supabase.auth.getSession();
      })
      .then(({ data }) => {
        if (cancelled) return;
        if (!data.session) return ask_again();
        set_email(data.session.user.email ?? "");
        set_step("choose");
      })
      .catch(() => {
        if (!cancelled) ask_again();
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (event: FormEvent<HTMLFormElement>, action: () => Promise<void>) => {
    event.preventDefault();
    set_error(null);
    set_busy(true);
    try {
      await action();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "That didn't work. Please try again.");
    } finally {
      set_busy(false);
    }
  };

  const send_email = (event: FormEvent<HTMLFormElement>) => run(event, async () => {
    const { error: failure } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: reset_email_url(window.location),
    });
    if (failure) throw failure;
    set_step("sent");
  });

  const save_password = (event: FormEvent<HTMLFormElement>) => run(event, async () => {
    if (password !== confirm_password) throw new Error("The passwords do not match.");
    const { error: failure } = await supabase.auth.updateUser({ password });
    if (failure) throw failure;
    set_step("done");
    await sign_out_everywhere();
  });

  // Anyone who had the old password is out too. Supabase returns a failure
  // here instead of throwing it, and the password is changed either way.
  const sign_out_everywhere = async () => {
    set_busy(true);
    const failure = await supabase.auth.signOut().then((result) => result.error, (thrown: unknown) => thrown);
    set_signed_out(!failure);
    set_busy(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
      <main className="w-full max-w-sm p-8 rounded-xl border border-slate-800 bg-slate-900 space-y-4">
        <h1 className="text-2xl font-bold text-white text-center">{TITLES[step]}</h1>
        {error && <p role="alert" className="text-sm text-red-400 text-center">{error}</p>}

        {step === "ask" && (
          <form onSubmit={send_email} className="space-y-4">
            <p className="text-sm text-slate-400 text-center">We'll email you a link to choose a new one.</p>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => set_email(event.target.value)}
              placeholder="Email"
              aria-label="Email"
              className={INPUT_CLASS}
            />
            <button type="submit" disabled={busy} className={BUTTON_CLASS}>
              {busy ? "Please wait..." : "Email me a link"}
            </button>
          </form>
        )}

        {step === "sent" && (
          <>
            <p role="status" className="text-sm text-teal-300 text-center">
              If {email.trim()} has an account, a link is on its way. Open the newest email we sent.
            </p>
            <p className="text-sm text-slate-400 text-center">Nothing after a few minutes? Look in spam, or check the address.</p>
            <button type="button" onClick={() => set_step("ask")} className="w-full text-sm text-teal-300 hover:text-teal-200">
              Try again
            </button>
          </>
        )}

        {step === "checking" && <p role="status" className="text-sm text-slate-400 text-center">One moment...</p>}

        {step === "choose" && (
          <form onSubmit={save_password} className="space-y-4">
            {email && <p className="text-sm text-slate-400 text-center break-words">For {email}</p>}
            <input type="email" autoComplete="username" value={email} readOnly hidden />
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(event) => set_password(event.target.value)}
              placeholder="New password (at least 8 characters)"
              aria-label="New password"
              className={INPUT_CLASS}
            />
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirm_password}
              onChange={(event) => set_confirm_password(event.target.value)}
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              className={INPUT_CLASS}
            />
            <button type="submit" disabled={busy} className={BUTTON_CLASS}>
              {busy ? "Please wait..." : "Save new password"}
            </button>
          </form>
        )}

        {step === "done" && busy && <p role="status" className="text-sm text-slate-400 text-center">Signing out your devices...</p>}
        {step === "done" && !busy && (signed_out ? (
          <>
            <p role="status" className="text-sm text-slate-400 text-center">Sign in with your new password on each device you use.</p>
            <a href={back_to_sign_in} className={BUTTON_CLASS}>Sign in</a>
          </>
        ) : (
          <>
            <p role="alert" className="text-sm text-amber-300 text-center">
              Your new password works, but we couldn't sign out your devices. Anyone already signed in to your account still is.
            </p>
            <button type="button" onClick={() => void sign_out_everywhere()} className={BUTTON_CLASS}>Sign out every device</button>
          </>
        ))}
        {step !== "done" && (
          <a href={back_to_sign_in} className="block text-sm text-teal-300 hover:text-teal-200 text-center">Back to sign in</a>
        )}
      </main>
    </div>
  );
}
