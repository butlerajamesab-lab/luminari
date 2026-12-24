"""Full database dump pinned to one snapshot, with a table-by-table row manifest.

Opens a read-only repeatable-read transaction, exports its snapshot, runs
pg_dump (directory format) on that same snapshot, then counts every table's
rows inside the held transaction, so the source counts and the dump describe
exactly the same moment. Also counts the rows written into each dump data
file. Large files are split into pieces and every piece gets a sha256.

Standard output is public (see run_quietly.py): it says only whether the dump
passed. Names and counts go to manifest.json, and errors to standard error,
which the workflow keeps private.

Usage: python dump_full_database.py --output DIR [--jobs 2] [--piece-mb 1900]
Env:   LUMINARI_BACKUP_DATABASE_URL (session pooler URL, port 5432)
"""
import argparse
import datetime
import gzip
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import time

import psycopg
from psycopg import sql

skip_schemas = ("pg_catalog", "information_schema")


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(8 * 1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def list_tables(cursor):
    cursor.execute(
        """
        select n.nspname, c.relname
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where c.relkind in ('r', 'p')
           and n.nspname <> all(%s) and n.nspname not like 'pg_toast%%'
           and n.nspname not like 'pg_temp%%'
         order by 1, 2
        """,
        (list(skip_schemas),),
    )
    return cursor.fetchall()


def list_extension_tables(cursor):
    """Tables owned by an extension (e.g. PostGIS spatial_ref_sys). pg_dump writes
    only their user-added rows (extension config filter), so their dump-file
    count is not comparable with a full count; they are compared after restore."""
    cursor.execute(
        """
        select n.nspname || '.' || c.relname
          from pg_depend d
          join pg_class c on c.oid = d.objid
          join pg_namespace n on n.oid = c.relnamespace
         where d.classid = 'pg_class'::regclass
           and d.refclassid = 'pg_extension'::regclass
           and d.deptype = 'e'
           and c.relkind in ('r', 'p')
        """
    )
    return sorted(row[0] for row in cursor.fetchall())


def count_dump_rows(dump_dir):
    """Map 'schema.table' -> rows written in the dump's COPY data file."""
    listing = subprocess.run(
        ["pg_restore", "--list", str(dump_dir)], check=True, capture_output=True, text=True
    ).stdout
    counts = {}
    for line in listing.splitlines():
        match = re.match(r"^(\d+); \d+ \d+ TABLE DATA (\S+) (\S+) ", line)
        if not match:
            continue
        dump_id, schema, table = match.groups()
        data_file = dump_dir / f"{dump_id}.dat.gz"
        if not data_file.exists():
            data_file = dump_dir / f"{dump_id}.dat"
        if not data_file.exists():
            continue
        opener = gzip.open if data_file.suffix == ".gz" else open
        rows = 0
        with opener(data_file, "rb") as handle:
            for raw in handle:
                if raw in (b"\\.\n", b"\n"):
                    continue
                rows += 1
        counts[f"{schema}.{table}"] = rows
    return counts


def split_large_files(dump_dir, piece_bytes):
    pieces = []
    for path in sorted(dump_dir.iterdir()):
        size = path.stat().st_size
        if size <= piece_bytes:
            pieces.append({"name": path.name, "bytes": size, "sha256": sha256_of(path)})
            continue
        whole_sha = sha256_of(path)
        subprocess.run(
            ["split", "-b", str(piece_bytes), "-d", "-a", "3", path.name, f"{path.name}.part_"],
            cwd=dump_dir, check=True,
        )
        path.unlink()
        parts = sorted(dump_dir.glob(f"{path.name}.part_*"))
        pieces.append({
            "name": path.name, "bytes": size, "sha256": whole_sha,
            "parts": [{"name": p.name, "bytes": p.stat().st_size, "sha256": sha256_of(p)} for p in parts],
        })
    return pieces


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--piece-mb", type=int, default=1900)
    args = parser.parse_args()

    database_url = os.environ["LUMINARI_BACKUP_DATABASE_URL"]
    output = pathlib.Path(args.output)
    dump_dir = output / "dump"
    output.mkdir(parents=True, exist_ok=True)
    started_at = datetime.datetime.now(datetime.timezone.utc)

    with psycopg.connect(database_url, autocommit=False) as holder:
        cursor = holder.cursor()
        cursor.execute("set transaction isolation level repeatable read, read only")
        cursor.execute("set statement_timeout = 0")
        cursor.execute("select pg_export_snapshot(), version(), pg_database_size(current_database()), now()")
        snapshot_id, server_version, database_bytes, snapshot_at = cursor.fetchone()
        print(f"snapshot {snapshot_id} at {snapshot_at}", file=sys.stderr, flush=True)

        dump_started = time.monotonic()
        dump = subprocess.run(
            [
                "pg_dump", "--format=directory", f"--jobs={args.jobs}", "--compress=6",
                f"--snapshot={snapshot_id}", "--no-sync", f"--file={dump_dir}", database_url,
            ],
        )
        # Not check=True: that error would print the whole command, password included.
        if dump.returncode != 0:
            print("Dump failed: pg_dump stopped with an error.", flush=True)
            sys.exit(1)
        dump_seconds = round(time.monotonic() - dump_started)
        print(f"pg_dump finished in {dump_seconds}s", file=sys.stderr, flush=True)

        tables = list_tables(cursor)
        extension_tables = list_extension_tables(cursor)
        cursor.execute("select rolname from pg_roles where rolname not like 'pg\\_%' order by 1")
        roles = [row[0] for row in cursor.fetchall()]
        source_counts = {}
        count_started = time.monotonic()
        for schema, table in tables:
            cursor.execute(
                sql.SQL("select count(*) from {}.{}").format(
                    sql.Identifier(schema), sql.Identifier(table)
                )
            )
            source_counts[f"{schema}.{table}"] = cursor.fetchone()[0]
        count_seconds = round(time.monotonic() - count_started)
        holder.rollback()

    dump_counts = count_dump_rows(dump_dir)
    mismatches = {
        name: {"source": rows, "dump": dump_counts.get(name)}
        for name, rows in source_counts.items()
        if name not in extension_tables
        and dump_counts.get(name, 0 if rows == 0 else None) != rows
    }
    pieces = split_large_files(dump_dir, args.piece_mb * 1024 * 1024)

    manifest = {
        "started_at": started_at.isoformat(),
        "snapshot_at": snapshot_at.isoformat(),
        "server_version": server_version,
        "database_bytes": database_bytes,
        "dump_seconds": dump_seconds,
        "count_seconds": count_seconds,
        "table_count": len(source_counts),
        "total_rows": sum(source_counts.values()),
        "dump_bytes": sum(p["bytes"] for p in pieces),
        "source_row_counts": source_counts,
        "extension_tables": extension_tables,
        "roles": roles,
        "dump_row_counts": dump_counts,
        "source_vs_dump_mismatches": mismatches,
        "files": pieces,
    }
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True))
    print(json.dumps({k: manifest[k] for k in ("table_count", "total_rows", "dump_bytes", "dump_seconds", "count_seconds")}), file=sys.stderr)
    if mismatches:
        print(f"source vs dump mismatches: {json.dumps(mismatches, indent=2)}", file=sys.stderr)
        print(f"Dump failed: {len(mismatches)} errors.", flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
