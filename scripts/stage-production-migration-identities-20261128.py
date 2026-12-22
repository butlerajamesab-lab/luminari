"""Stage the captured production migration identity set, never execute SQL.

This verifies names and conservation, not schema equivalence or deployment
approval. Run from the repository root. The output must not already exist.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import re
import shutil
from pathlib import Path
from forward_migration_inventory import read_forward

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = ROOT / "supabase/verification/production_live_migration_inventory_20261128.tsv"
PENDING = ROOT / "supabase/verification/production_unrecorded_repository_migrations_20261128.tsv"
RECONCILED = ROOT / "supabase/verification/production_reconciled_identities_20261222.tsv"
MIGRATIONS = ROOT / "supabase/migrations"


def read_tsv(path):
    with path.open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream, delimiter="\t"))


def git_blob_sha(body):
    return hashlib.sha1(f"blob {len(body)}\0".encode() + body).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--include-forward", action="store_true", help="Stage pinned forward migrations for disposable replay")
    parser.add_argument("--include-reconciled", action="store_true", help="Stage the identities that were live before they were recorded")
    args = parser.parse_args()
    output = args.output.resolve()
    if output == ROOT or ROOT in output.parents:
        raise SystemExit("output must be outside the repository")
    if output.exists():
        raise SystemExit("output already exists")
    live = read_tsv(INVENTORY)
    pending = read_tsv(PENDING)
    if len(live) != 647 or len(pending) != 21:
        raise SystemExit("captured inventory count mismatch")
    live_by_id = {r["version"]: r for r in live}
    pending_by_id = {r["version"]: r for r in pending}
    if len(live_by_id) != len(live) or len(pending_by_id) != len(pending):
        raise SystemExit("duplicate identity in inventory")
    if live_by_id.keys() & pending_by_id.keys():
        raise SystemExit("pending identity also in production")
    # Files that were live but unrecorded on 2026-11-28 and moved to the active
    # directory on 2026-12-22. The dated 2026-11-28 inventory is left as captured.
    reconciled = {r["version"]: r for r in read_tsv(RECONCILED)}
    if len(reconciled) != 16:
        raise SystemExit("reconciled identity count mismatch")
    for version, row in reconciled.items():
        original = pending_by_id.get(version)
        if (original is None or original["production_alias"]
                or original["filename"] != row["filename"]
                or original["pinned_git_blob"] != row["pinned_git_blob"]):
            raise SystemExit(f"reconciled identity differs from the set-aside record: {version}")
    local = {}
    for file in MIGRATIONS.glob("*.sql"):
        version = file.name.split("_", 1)[0]
        if not re.fullmatch(r"\d{14}", version):
            raise SystemExit(f"unclassified migration filename: {file.name}")
        if version in local:
            raise SystemExit(f"duplicate local migration: {version}")
        local[version] = file
    recovered = [r for r in live if r["prior_classification"] == "recovered_identity"]
    if len(recovered) != 5:
        raise SystemExit("unexpected recovery count")
    forward = read_forward(ROOT, set(live_by_id), set(pending_by_id))
    expected_local = set(live_by_id) | set(forward) | set(reconciled)
    if set(local) != expected_local:
        raise SystemExit(f"local identity drift: missing={sorted(expected_local-set(local))}, extra={sorted(set(local)-expected_local)}")
    held = ROOT / "supabase/verification/held_migrations"
    if {p.name for p in held.glob("*.sql")} != {r["filename"] for r in pending if r["version"] not in reconciled}:
        raise SystemExit("held file conservation failure")
    for row in pending:
        source = (MIGRATIONS if row["version"] in reconciled else held) / row["filename"]
        if source.name != row["filename"] or git_blob_sha(source.read_bytes()) != row["pinned_git_blob"]:
            raise SystemExit(f"pending SQL changed: {source}")
        alias = row["production_alias"]
        if alias and alias not in live_by_id:
            raise SystemExit(f"unknown alternate identity: {alias}")
    copies = []
    for row in live:
        filename = f'{row["version"]}_{row["name"]}.sql'
        if not re.fullmatch(r"\d{14}_[A-Za-z0-9_-]+\.sql", filename):
            raise SystemExit(f"unsafe migration filename: {filename}")
        source = ROOT / row["file_path"]
        if source.name != filename or not source.is_file():
            raise SystemExit(f"missing or mismatched source: {source}")
        if row["prior_classification"] == "recovered_identity":
            if row["statement_count"] != "1" or hashlib.md5(source.read_bytes()).hexdigest() != row["joined_statement_md5"]:
                raise SystemExit(f"recovered SQL hash mismatch: {source}")
            if source.read_bytes() != local[row["version"]].read_bytes():
                raise SystemExit(f"active recovery differs from archive: {source}")
        elif source != local[row["version"]]:
            raise SystemExit(f"source path mismatch: {source}")
        copies.append((local[row["version"]], filename))
    if args.include_forward:
        copies.extend((local[version], filename) for version, (filename, _) in sorted(forward.items()))
    if args.include_reconciled:
        copies.extend((local[version], row["filename"]) for version, row in sorted(reconciled.items()))
    output.mkdir(parents=True)
    for source, filename in copies:
        shutil.copyfile(source, output / filename)
    if {p.name for p in output.iterdir()} != {name for _, name in copies}:
        raise SystemExit("staged directory conservation failure")
    print("PRODUCTION_IDENTITY_STAGE=PASS")
    print(f"STAGED_IDENTITIES={len(copies)}")
    print(f"PINNED_FORWARD_IDENTITIES={len(forward)}")
    print(f"FORWARD_IDENTITIES_STAGED={len(forward) if args.include_forward else 0}")
    print(f"RECONCILED_IDENTITIES_STAGED={len(reconciled) if args.include_reconciled else 0}")
    print(f"RECOVERED_EXACT_SQL={len(recovered)}")
    print(f"ALTERNATE_IDENTITIES_EXCLUDED={sum(bool(r['production_alias']) for r in pending)}")
    print(f"UNRECORDED_CANDIDATES_EXCLUDED={sum(not r['production_alias'] and r['version'] not in reconciled for r in pending)}")
    print(f"LEDGER_ROWS_WITHOUT_STATEMENT_ARRAY={sum(not r['statement_count'] for r in live)}")
    print("SQL_EXECUTED=0; PRODUCTION_WRITES=0; DEPLOYMENT_AUTHORIZED=false")


if __name__ == "__main__":
    main()
