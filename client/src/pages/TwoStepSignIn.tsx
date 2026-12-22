import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { supabase } from "@/lib/supabase";
import {
  normalize_code,
  read_return_path,
  read_two_step_state,
  remove_authenticator,
  start_enrollment,
  two_step_error_message,
  verify_code,
  type pending_enrollment,
  type two_step_state,
} from "@/lib/two-step-sign-in";

const FIELD_CLASS =
  "w-full px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-teal-500 focus-visible:ring-2 focus-visible:ring-teal-500";
const PRIMARY_CLASS =
  "w-full min-h-11 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white font-medium disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-teal-300";
const SECONDARY_CLASS =
  "w-full min-h-11 px-4 py-2 rounded-lg border border-slate-600 text-slate-100 hover:bg-slate-800 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-teal-300";

export default function two_step_sign_in_page() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const return_path = read_return_path(window.location.search);
  const [state, set_state] = useState<two_step_state | null>(null);
  const [enrollment, set_enrollment] = useState<pending_enrollment | null>(null);
  const [chosen_id, set_chosen_id] = useState("");
  const [name, set_name] = useState("");
  const [code, set_code] = useState("");
  const [removing_id, set_removing_id] = useState<string | null>(null);
  const [busy, set_busy] = useState(false);
  const [error, set_error] = useState<string | null>(null);

  const load = useCallback(async () => {
    const next = await read_two_step_state(supabase.auth);
    set_state(next);
    return next;
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    set_busy(true);
    set_error(null);
    try {
      await action();
    } catch (failure) {
      set_error(two_step_error_message(failure));
    } finally {
      set_busy(false);
    }
  }, []);

  useEffect(() => {
    void run(async () => { await load(); });
  }, [load, run]);

  const authenticators = state?.authenticators ?? [];
  const selected_id = authenticators.some((item) => item.id === chosen_id) ? chosen_id : authenticators[0]?.id ?? "";
  const default_name = authenticators.length === 0 ? "Main authenticator" : "Backup authenticator";

  const begin_setup = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      set_enrollment(await start_enrollment(supabase.auth, name || default_name));
      set_code("");
    });
  };

  const finish_setup = (event: FormEvent) => {
    event.preventDefault();
    if (!enrollment) return;
    void run(async () => {
      set_code("");
      await verify_code(supabase.auth, enrollment.factor_id, code);
      set_enrollment(null);
      set_name("");
      // Stay here: the next step is adding a backup.
      await load();
    });
  };

  const enter_code = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      set_code("");
      await verify_code(supabase.auth, selected_id, code);
      const next = await load();
      if (next.status === "verified" && return_path) navigate(return_path, { replace: true });
    });
  };

  const confirm_removal = (factor_id: string) =>
    void run(async () => {
      await remove_authenticator(supabase.auth, factor_id);
      set_removing_id(null);
      await load();
    });

  const code_field = (
    <label className="block space-y-1 text-sm text-slate-200">
      <span>6-digit code</span>
      <input
        value={code}
        onChange={(event) => set_code(normalize_code(event.target.value))}
        inputMode="numeric"
        autoComplete="one-time-code"
        className={`${FIELD_CLASS} text-xl tracking-[0.4em]`}
      />
    </label>
  );

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-8">
      <div className="w-full max-w-md p-6 sm:p-8 rounded-xl border border-slate-800 bg-slate-900 space-y-5 text-slate-200">
        <h1 className="text-2xl font-bold text-white">Two-step sign-in</h1>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

        {!state && (error
          ? <button type="button" className={PRIMARY_CLASS} disabled={busy} onClick={() => void run(async () => { await load(); })}>Try again</button>
          : <p role="status" className="text-sm text-slate-300">Checking your account...</p>)}

        {state?.status === "signed_out" && (
          <>
            <p className="text-sm">Sign in with your email and password first. Then you'll come back here for the second step.</p>
            <button type="button" className={PRIMARY_CLASS} onClick={() => navigate(getLoginUrl())}>Sign in</button>
          </>
        )}

        {state?.status === "needs_code" && (
          <form onSubmit={enter_code} className="space-y-4">
            <p className="text-sm">Open your authenticator app and enter the code it shows for Luminari Lighthouse.</p>
            {authenticators.length > 1 && (
              <label className="block space-y-1 text-sm">
                <span>Which authenticator?</span>
                <select value={selected_id} onChange={(event) => set_chosen_id(event.target.value)} className={FIELD_CLASS}>
                  {authenticators.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            {code_field}
            <button type="submit" className={PRIMARY_CLASS} disabled={busy || code.length !== 6}>Verify code</button>
          </form>
        )}

        {(state?.status === "needs_setup" || state?.status === "verified") && !enrollment && (
          <>
            {state.status === "verified" && (
              <p role="status" className="text-sm text-teal-200">Your second step is done for this sign-in.</p>
            )}
            {state.status === "verified" && return_path && (
              <button type="button" className={PRIMARY_CLASS} onClick={() => navigate(return_path, { replace: true })}>Continue</button>
            )}
            {authenticators.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-white">Your authenticators</h2>
                <ul className="space-y-2">
                  {authenticators.map((item) => (
                    <li key={item.id} className="rounded-lg border border-slate-700 p-3 text-sm space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="break-words min-w-0">
                          {item.name}
                          <span className="block text-slate-400">Added {new Date(item.added_at).toLocaleDateString()}</span>
                        </span>
                        {removing_id !== item.id && (
                          <button type="button" aria-label={`Remove ${item.name}`} className="min-h-11 px-3 text-slate-200 underline" disabled={busy} onClick={() => set_removing_id(item.id)}>
                            Remove
                          </button>
                        )}
                      </div>
                      {removing_id === item.id && (
                        <div className="space-y-2">
                          <p>
                            {authenticators.length === 1
                              ? `${item.name} is your only authenticator. Pages that need two-step sign-in will stay closed to you until you add another.`
                              : `Codes from ${item.name} will stop working.`}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button type="button" className={SECONDARY_CLASS} disabled={busy} onClick={() => set_removing_id(null)}>Keep it</button>
                            <button type="button" className="min-h-11 rounded-lg bg-red-700 hover:bg-red-600 text-white disabled:opacity-50" disabled={busy} onClick={() => confirm_removal(item.id)}>Remove it</button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <form onSubmit={begin_setup} className="space-y-3">
              <h2 className="text-base font-semibold text-white">
                {authenticators.length === 0 ? "Set up your authenticator" : authenticators.length === 1 ? "Add a backup now" : "Add another authenticator"}
              </h2>
              <p className="text-sm">
                {authenticators.length === 0
                  ? "You'll need an authenticator app on your phone or computer, such as Google Authenticator, 1Password or Authy."
                  : authenticators.length === 1
                    ? "If you lose the only device that makes your codes, you lose this way in. Put a backup on a different device."
                    : "You can add one for each device you use."}
              </p>
              <label className="block space-y-1 text-sm">
                <span>Name for this authenticator</span>
                <input value={name} onChange={(event) => set_name(event.target.value)} placeholder={default_name} maxLength={60} className={FIELD_CLASS} />
              </label>
              <button type="submit" className={authenticators.length === 0 ? PRIMARY_CLASS : SECONDARY_CLASS} disabled={busy}>
                {authenticators.length === 0 ? "Start setup" : "Add authenticator"}
              </button>
            </form>
          </>
        )}

        {enrollment && (
          <form onSubmit={finish_setup} className="space-y-4">
            <p className="text-sm">Scan this with your authenticator app.</p>
            <img src={enrollment.qr_code} alt="QR code for your authenticator app. The setup key below does the same thing." className="mx-auto w-48 h-48 rounded-lg bg-white p-2" />
            <div className="text-sm space-y-1">
              <p>Can't scan? Type this setup key into the app:</p>
              <code className="block break-all rounded bg-slate-800 p-2 text-slate-100">{enrollment.setup_key}</code>
              <p className="text-slate-300">Anyone with this key can make your codes. If you keep a copy, keep it offline and away from this device.</p>
            </div>
            {code_field}
            <p className="text-sm text-slate-300">When this finishes, your other devices are signed out and need to sign in again.</p>
            <button type="submit" className={PRIMARY_CLASS} disabled={busy || code.length !== 6}>Verify and finish</button>
            <button type="button" className={SECONDARY_CLASS} disabled={busy} onClick={() => { set_enrollment(null); set_code(""); set_error(null); }}>Cancel setup</button>
          </form>
        )}

        {state && state.status !== "signed_out" && (
          <details className="text-sm border-t border-slate-800 pt-4">
            <summary className="cursor-pointer py-2 text-slate-100">Lost your authenticator?</summary>
            <div className="space-y-2 pt-2 text-slate-300">
              <p>Use a code from your backup authenticator. If you kept your setup key, type it into any authenticator app and it will make the same codes again.</p>
              {user?.role === "admin" ? (
                <>
                  <p>If both are gone, you can clear the lost authenticator from outside Lighthouse, as the owner of its database:</p>
                  <ol className="list-decimal pl-5 space-y-1">
                    <li>Sign in at <a className="underline text-teal-200" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">supabase.com/dashboard</a> and open the Lighthouse project.</li>
                    <li>In the SQL Editor, run the reset in <a className="underline text-teal-200" href="https://github.com/butlerajamesab-lab/luminari/blob/main/docs/TWO_STEP_SIGN_IN_RECOVERY.md" target="_blank" rel="noreferrer">the recovery steps</a>.</li>
                    <li>Come back here, sign in with your password, and set up a new authenticator.</li>
                  </ol>
                  <p>Your Supabase sign-in is the last way back, so don't let it depend on the same phone.</p>
                </>
              ) : (
                <p>If both are gone, ask the Lighthouse administrator to clear the lost authenticator. You'll then set up a new one here.</p>
              )}
            </div>
          </details>
        )}
      </div>
    </main>
  );
}
