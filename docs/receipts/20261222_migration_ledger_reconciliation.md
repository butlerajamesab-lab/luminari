# Migration ledger reconciliation, 2026-12-22

Alexander, 2026-12-22: "A red check means something's broken. So we need to go through and make sure all the migrations match to GitHub. And if there's missing migrations, remedy."

This continues `20261129_production_migration_directory_cutover_candidate.md`.

## What was wrong

1. Three migrations recorded in the live ledger had no file in GitHub, so the Supabase check on `main` failed with "Remote migration versions not found in local migrations directory": 20261201184640 (waiting in PR 945 since 2026-12-01), 20261221104814 and 20261221121227.
2. Sixteen migration files whose changes are live were set aside in `supabase/verification/held_migrations` and were not in the live ledger. Previews build from `supabase/migrations` only, so they built an older `register_docket_legislative_version_spine`, and the guard in 20261216051443 refused it.

## What this change does

- Adds the three missing files. The statements that ran live are reproduced byte for byte (md5 of the live ledger text): aa7f8807b667f40bba8b2b33fceab47d and ab1975d014551b4fdf3e406285efcf24 in `supabase/verification/applied/`, and 26096f5852cbb6086a5fb02790d42238 in the active file itself. The active copies of the first two differ only so that an empty database can run them.
- Moves the sixteen live files, bytes unchanged, into `supabase/migrations`. They are listed in `supabase/verification/production_reconciled_identities_20261222.tsv`. The dated 2026-11-28 and 2026-11-29 records are left as captured.
- Fresh replay now tests exactly the active directory. Before, it added the set-aside files itself, which is why it stayed green while previews were red.

## Still set aside, on purpose

- Four alternate identities: the same change is already recorded live under another version.
- 20261123190000 `genome_rosetta_certification_receipt_v1`: never applied live.

## Order that matters

The sixteen versions must be recorded in the live ledger BEFORE this change is merged. Otherwise the integration on `main` would see them as pending and could run them again. The ledger rows are bookkeeping only: they run none of the migrations' SQL, and each says it was recorded afterwards, not when it ran.

## Evidence

- All 665 live ledger rows were compared with the files by version, name and SQL text (whitespace and semicolons ignored). 64 rows carry no SQL to compare. 59 files differ in text: 54 were already documented in `scripts/audit-supabase-migration-ledger-parity.py`; the other five differ only in comments, transaction wrappers, `analyze` and lock-timeout lines, or a guard for databases without pg_cron.
- `supabase/verification/20261222_reconciled_identity_catalog.readonly.sql` was run on production and on this PR's preview, built from empty. Every column, index, trigger and view it covers matches, and so does every function present in both, including `register_docket_legislative_version_spine`. The remaining differences are not made by the sixteen files:
  - table grants on ten tables, because production's default grants are wider than a new project's;
  - `docket_bill_processing_queue` allows the state `retired` in production only;
  - three signal functions exist in production only (see below).

## Still open: live objects no migration creates

Counting tables, views and functions outside the Supabase-managed schemas, production has 712, 367 and 338. A database built from these files has 513, 182 and 288. So at least 199 tables, 185 views and 50 functions are live without any migration in the ledger or in GitHub. This change does not touch them.
