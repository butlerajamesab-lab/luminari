# Two-step sign-in: turning it on, and getting back in

The page is `/two-step-sign-in`. It lets a signed-in person add an authenticator app, enter a code, add a backup and remove one. The tribal council gate already refuses any session without the second step; this page does not change that rule.

## Turning it on

1. In the Supabase dashboard for the Lighthouse project, under Authentication, confirm that authenticator app (TOTP) enrollment and verification are both enabled. `supabase/config.toml` lists them as disabled, but Supabase does not apply auth settings from that file to production by default, so the dashboard is what counts.
2. Set `VITE_LIGHTHOUSE_TWO_STEP_SIGNIN=true` on the LIGHTHOUSE service in Render and redeploy. It is read when the site is built.
3. The administrator adds a main authenticator right away, then a backup on a different device. Until the first one is added, a password alone is enough to add one.

To turn it off, remove the variable and redeploy. Authenticators already added stay on the account, and ordinary sign-in keeps working.

## What losing the second step does and does not block

Ordinary sign-in to Lighthouse still works with email and password. Only pages that need two-step sign-in, today the council gate, stay closed.

## Getting back in

Supabase does not offer recovery codes. In order:

1. **Backup authenticator.** Choose it on the page and enter its code. Then remove the lost one.
2. **Saved setup key.** Type it into any authenticator app. It makes the same codes again.
3. **Owner reset.** Only someone who can sign in to the Supabase dashboard for the Lighthouse project can do this. For anyone other than yourself, confirm who is asking first, by a route you already trust.

Open the SQL Editor for the Lighthouse project. Look first:

```sql
select f.id, f.friendly_name, f.status, f.created_at
from auth.mfa_factors f
join auth.users u on u.id = f.user_id
where u.email = 'the-account-email';
```

Then remove the lost authenticator by its id, and sign the account out everywhere, because a session that already passed the second step may still be open on the lost device:

```sql
begin;
delete from auth.sessions
where user_id = (select user_id from auth.mfa_factors where id = 'the-factor-id');
delete from auth.mfa_factors where id = 'the-factor-id';
commit;
```

An access token already issued can keep working until it expires, normally within an hour. Sign in again with the password and set up a new authenticator and a new backup. This removes no case, tribal or account data.

The Supabase dashboard sign-in is the last way back. If it uses its own authenticator, that needs a backup on a different device too.
