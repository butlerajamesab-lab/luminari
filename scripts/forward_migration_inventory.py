"""Read and validate explicitly pinned forward migration identities.
The frozen production baseline and held inventory are never reclassified here.
"""
import csv
import hashlib
import re
from pathlib import Path
from datetime import datetime

def valid_migration_timestamp(version: str) -> bool:
    """Require a real calendar timestamp for newly admitted identities only."""
    if not re.fullmatch(r"[0-9]{14}", version):
        return False
    try:
        datetime.strptime(version, "%Y%m%d%H%M%S")
    except ValueError:
        return False
    return True

def read_forward(root: Path, baseline: set[str], held: set[str]) -> dict[str, tuple[str, str]]:
    path = root / "supabase/verification/forward_migration_candidates.tsv"
    with path.open(encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream, delimiter="\t")
        if reader.fieldnames != ["version", "filename", "pinned_git_blob"]:
            raise SystemExit("invalid forward migration manifest header")
        rows = list(reader)
    result = {}
    for row in rows:
        version, name, blob = row["version"], row["filename"], row["pinned_git_blob"]
        if (not valid_migration_timestamp(version) or version <= max(baseline)
            or version in baseline or version in held or version in result
            or not re.fullmatch(version + r"_[A-Za-z0-9_-]+\.sql", name)
            or not re.fullmatch(r"[0-9a-f]{40}", blob)):
            raise SystemExit(f"invalid or duplicate forward migration identity: {version}")
        source = root / "supabase/migrations" / name
        if not source.is_file():
            raise SystemExit(f"forward migration missing: {name}")
        body = source.read_bytes()
        if hashlib.sha1(f"blob {len(body)}\0".encode() + body).hexdigest() != blob:
            raise SystemExit(f"forward migration bytes changed: {name}")
        result[version] = (name, blob)
    return result
