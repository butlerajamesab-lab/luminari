# Full database backup

Workflow: `.github/workflows/full_database_backup.yml`. Scripts: `scripts/full_database_backup/`.

## What it does

1. Opens one read-only repeatable-read transaction on production and exports its snapshot.
2. Runs `pg_dump --format=directory` on that snapshot, with 2 workers by default (production is on Small compute).
3. Inside the same transaction, counts the rows of every table, so the counts describe the same moment as the dump.
4. Counts the rows written into each dump data file and fails if any table differs from the source.
5. Splits any file over 1,900 MB into pieces and records a sha256 for every piece and every whole file in `manifest.json`.
6. Copies everything to Google Drive under `luminari_database_backups/<UTC stamp>/` and checks the copy with `rclone check`.
7. In a separate job, fetches that copy back from Drive, checks every sha256, and rejoins the pieces. It then restores into a scratch `supabase/postgres` container (the same build as production, 17.6.1.104) and compares row counts table by table with the source counts. The result is saved as `restore_report_<run>.json` next to the backup, one file for each test. The scratch container and the fetched copy are then removed.
8. If either job fails, it opens a GitHub issue, and GitHub emails the repository owner.

Schedule: 09:17 UTC on the 1st of January, April, July and October. You can also run it by hand from the Actions tab (`workflow_dispatch`).

Production load: the dump reads the whole database once, and the source count reads it again. The snapshot transaction stays open for the whole dump, which holds back vacuum for that time. Keep `jobs` at 2 on Small compute.

## What the public log shows

The repository is public, so the log says only whether each step passed, how many errors there were, and the name of the report. Error text, table names, row counts and role names are never printed, because a database error can quote a stored value. Everything else is beside the backup in Google Drive: `manifest.json`, `dump_log_<run>.txt`, `restore_report_<run>.json` and `restore_log_<run>.txt`. Nothing is uploaded to GitHub. `<run>` is the GitHub run number and attempt. Tests made before December 24, 2026 are named `restore_report.json`.

## Setup (once)

1. **Secret `LUMINARI_BACKUP_DATABASE_URL`**: the Supabase *session pooler* connection string, port 5432 (Dashboard → Connect → Session pooler). GitHub runners have no IPv6, so the direct `db.<ref>.supabase.co` host does not work from them.
2. **Secret `LUMINARI_BACKUP_RCLONE_CONFIG`**: an rclone config with a Drive remote named `luminari_drive`. On your own computer:
   - run `rclone config`, add a new remote, name it `luminari_drive`, type `drive`, scope `drive.file`, and sign in with your Google account;
   - paste the full contents of `~/.config/rclone/rclone.conf` into the secret.
   A Google service account can't be used here, because service accounts have no storage of their own in a personal My Drive.
3. Optional **variable `LUMINARI_BACKUP_DRIVE_FOLDER`** (default `luminari_database_backups`).

## Test a stored backup again

Run the workflow by hand with `restore_stamp` set to the backup's folder name in Drive. It makes no new backup and does not read production.

Two things a plain dump does not hold:

- **Roles.** `manifest.json` lists their names. On a new server, create the missing ones (`codex_readonly_user` on Supabase) before restoring, or the grants to them fail.
- **The key that unlocks `vault.secrets`.** The rows are restored still encrypted. Only a server with the same Supabase root key can read them, so keep those values somewhere else too.

## Restore for real

1. `rclone copy luminari_drive:luminari_database_backups/<stamp> ./backup`
2. `python3 scripts/full_database_backup/verify_restore.py --backup ./backup --scratch-url <target>`

`verify_restore.py` checks the hashes, rejoins the pieces, restores into the target and compares the counts.
