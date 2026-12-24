"""Restore a full dump into a scratch database and compare row counts table by table.

Steps: check every piece's sha256 against manifest.json, rejoin split files and
check the whole-file sha256, pg_restore into the scratch database, then count
every table there and compare with the source counts taken in the dump's
snapshot. Writes a report next to the backup and exits non-zero on any mismatch.

Standard output is public (see run_quietly.py): it says only whether the
restore passed, how many errors there were, and where the report is. A database
error can quote a stored value, so error text, names and counts go to the
report and to standard error, which the workflow keeps private.

Any pg_restore error fails the check (a restore that loads every row but
misses an index, constraint or function is not a complete restore), unless
the error matches a pattern in expected_restore_errors.txt next to this
script, where each accepted pattern carries the reason it is harmless. In the
same way, expected_restore_differences.txt names the tables whose rows pg_dump
leaves out by design.

Usage: python verify_restore.py --backup DIR --scratch-url URL [--jobs 2]
       [--report-name restore_report.json]
"""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import time

import psycopg
from psycopg import sql

# For backups made before the manifest recorded roles (2026-12-22): the
# production roles that the scratch image does not come with.
roles_before_manifest = ["codex_readonly_user", "supabase_functions_admin", "supabase_realtime_admin"]


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(8 * 1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def read_expected_errors():
    path = pathlib.Path(__file__).with_name("expected_restore_errors.txt")
    if not path.exists():
        return []
    patterns = []
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            patterns.append(re.compile(line))
    return patterns


def read_expected_differences():
    path = pathlib.Path(__file__).with_name("expected_restore_differences.txt")
    lines = path.read_text().splitlines() if path.exists() else []
    return {line.strip() for line in lines if line.strip() and not line.startswith("#")}


def create_missing_roles(scratch_url, role_names):
    """pg_dump does not hold roles, so grants to them fail on a blank server.
    Creates each missing one without login; returns the names it created."""
    created = []
    with psycopg.connect(scratch_url, autocommit=True) as connection:
        cursor = connection.cursor()
        cursor.execute("select rolname from pg_roles")
        present = {row[0] for row in cursor.fetchall()}
        for name in role_names:
            if name not in present:
                cursor.execute(sql.SQL("create role {} nologin").format(sql.Identifier(name)))
                created.append(name)
    return created


def check_and_rejoin(dump_dir, files):
    expected = [part["name"] for entry in files for part in entry.get("parts") or [entry]]
    missing = [name for name in expected if not (dump_dir / name).exists()]
    if missing:
        return [f"missing file: {name}" for name in missing]
    problems = []
    for entry in files:
        parts = entry.get("parts")
        if not parts:
            if sha256_of(dump_dir / entry["name"]) != entry["sha256"]:
                problems.append(f"sha256 mismatch: {entry['name']}")
            continue
        for part in parts:
            if sha256_of(dump_dir / part["name"]) != part["sha256"]:
                problems.append(f"sha256 mismatch: {part['name']}")
        with open(dump_dir / entry["name"], "wb") as whole:
            for part in parts:
                piece = dump_dir / part["name"]
                with open(piece, "rb") as handle:
                    for block in iter(lambda: handle.read(8 * 1024 * 1024), b""):
                        whole.write(block)
                piece.unlink()
        if sha256_of(dump_dir / entry["name"]) != entry["sha256"]:
            problems.append(f"sha256 mismatch after rejoin: {entry['name']}")
    return problems


def finish(report_path, report, error_count):
    """Write the full report, then say only what anyone may read."""
    report_path.write_text(json.dumps({"passed": error_count == 0, "error_count": error_count, **report}, indent=2, sort_keys=True))
    result = "passed" if error_count == 0 else "failed"
    print(f"Restore test {result}. Errors: {error_count}. Full report: {report_path.name}, beside the backup in Google Drive.", flush=True)
    sys.exit(0 if error_count == 0 else 1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--backup", required=True)
    parser.add_argument("--scratch-url", required=True)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--report-name", default="restore_report.json")
    args = parser.parse_args()

    backup = pathlib.Path(args.backup)
    dump_dir = backup / "dump"
    report_path = backup / args.report_name
    manifest = json.loads((backup / "manifest.json").read_text())

    problems = check_and_rejoin(dump_dir, manifest["files"])
    if problems:
        print("\n".join(problems), file=sys.stderr)
        finish(report_path, {"snapshot_at": manifest["snapshot_at"], "file_problems": problems}, len(problems))

    created_roles = create_missing_roles(args.scratch_url, manifest.get("roles", roles_before_manifest))

    restore_started = time.monotonic()
    restore = subprocess.run(
        ["pg_restore", f"--jobs={args.jobs}", "--no-owner", "--dbname", args.scratch_url, str(dump_dir)],
        capture_output=True, text=True,
    )
    restore_seconds = round(time.monotonic() - restore_started)
    restore_errors = [line for line in restore.stderr.splitlines() if "error:" in line]
    expected_patterns = read_expected_errors()
    unexpected_errors = [line for line in restore_errors if not any(p.search(line) for p in expected_patterns)]

    restored_counts = {}
    with psycopg.connect(args.scratch_url, autocommit=True) as connection:
        cursor = connection.cursor()
        for name in manifest["source_row_counts"]:
            schema, table = name.split(".", 1)
            try:
                cursor.execute(sql.SQL("select count(*) from {}.{}").format(sql.Identifier(schema), sql.Identifier(table)))
                restored_counts[name] = cursor.fetchone()[0]
            except psycopg.Error as error:
                restored_counts[name] = f"error: {error.__class__.__name__}"

    mismatches = {
        name: {"source": rows, "restored": restored_counts.get(name)}
        for name, rows in manifest["source_row_counts"].items()
        if restored_counts.get(name) != rows
    }
    # Accepted only when the scratch copy is empty: rows that differ in number
    # are always a failure.
    accepted_differences = {
        name: mismatches.pop(name)
        for name in sorted(read_expected_differences() & mismatches.keys())
        if mismatches[name]["restored"] == 0
    }
    report = {
        "snapshot_at": manifest["snapshot_at"],
        "table_count": manifest["table_count"],
        "tables_matching": manifest["table_count"] - len(mismatches) - len(accepted_differences),
        "total_rows_source": manifest["total_rows"],
        "total_rows_restored": sum(v for v in restored_counts.values() if isinstance(v, int)),
        "restore_seconds": restore_seconds,
        "restore_exit_code": restore.returncode,
        "restore_error_count": len(restore_errors),
        "unexpected_restore_error_count": len(unexpected_errors),
        "restore_errors": restore_errors[:200],
        "unexpected_restore_errors": unexpected_errors[:200],
        "accepted_differences": accepted_differences,
        "roles_created_in_scratch": created_roles,
        "mismatches": mismatches,
    }
    print(restore.stderr, file=sys.stderr)
    if mismatches:
        print(f"row count mismatches: {json.dumps(mismatches, indent=2)}", file=sys.stderr)
    stopped_without_a_reason = restore.returncode != 0 and not restore_errors
    finish(report_path, report, len(unexpected_errors) + len(mismatches) + int(stopped_without_a_reason))


if __name__ == "__main__":
    main()
