"""Disposable fresh replay only; exercise the exact runtime claim in two sessions."""
import re
import subprocess
from pathlib import Path

DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
CMD = ["psql", DB, "-XAtq", "-v", "ON_ERROR_STOP=1"]
SCHEMA = "ingestion_concurrency_fixture"
source = Path("server/civic-genome-rosetta-ingestion-driver.ts").read_text()
claim = re.search(r"export const CLAIM_INGESTION_JOBS_SQL = "+chr(96)+r"([\s\S]*?)"+chr(96)+r";", source).group(1)
lease = re.search(r"const LEASE_STALE_AFTER_MINUTES = (\d+);", source).group(1)
claim = claim.replace("$"+"{LEASE_STALE_AFTER_MINUTES}", lease)
claim = claim.replace("public.civic_genome_legislative_version_queue", SCHEMA+".queue")
claim = claim.replace("public.civic_genome_bill_version", SCHEMA+".version")
assert "public." not in claim and "$"+"{" not in claim

def run(sql):
    return subprocess.run(CMD, input="SET statement_timeout='10s';\n"+sql,
                          text=True, check=True, capture_output=True, timeout=20).stdout.strip()

def sql(worker, limit):
    # $3/$4 are the run cursor; null means a fresh run starting at the oldest row.
    return (claim.replace("$1", str(limit)).replace("$2", "'"+worker+"'")
            .replace("$3", "null").replace("$4", "null")+";")

def ids(output):
    return [int(row.split("|")[0][-12:]) for row in output.splitlines() if row]

setup = f"""
CREATE SCHEMA {SCHEMA};
CREATE TABLE {SCHEMA}.version (
  bill_version_id uuid PRIMARY KEY, processing_state text NOT NULL,
  receipt_json jsonb NOT NULL DEFAULT '{{}}'
);
CREATE TABLE {SCHEMA}.queue (
  queue_id uuid PRIMARY KEY, bill_version_id uuid UNIQUE NOT NULL,
  queue_state text NOT NULL, next_attempt_at timestamptz NOT NULL,
  locked_at timestamptz, locked_by text, created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
INSERT INTO {SCHEMA}.version(bill_version_id,processing_state)
SELECT ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
       CASE WHEN n=6 THEN 'source_ingested' ELSE 'registered' END
FROM generate_series(1,8) n;
INSERT INTO {SCHEMA}.queue
SELECT bill_version_id,bill_version_id,
       CASE WHEN right(bill_version_id::text,1)='7' THEN 'held' ELSE 'eligible' END,
       CASE WHEN right(bill_version_id::text,1)='8' THEN now()+interval '1 day' ELSE now()-interval '1 day' END,
       CASE WHEN right(bill_version_id::text,1)='4' THEN now()-interval '1 minute'
            WHEN right(bill_version_id::text,1)='5' THEN now()-make_interval(mins=>{lease}+1) END,
       NULL, '2026-01-01'::timestamptz, now()
FROM {SCHEMA}.version;
CREATE INDEX ON {SCHEMA}.version(bill_version_id) WHERE processing_state='registered';
CREATE INDEX ON {SCHEMA}.queue(locked_at,queue_id) WHERE queue_state='eligible' AND locked_at IS NOT NULL;
"""
run(setup)
a = None
try:
    a = subprocess.Popen(CMD, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, bufsize=1)
    a.stdin.write("SET statement_timeout='10s'; BEGIN;\n"+sql("worker_a",2)+"\n\\echo A_READY\n")
    a.stdin.flush()
    lines = []
    while True:
        line = a.stdout.readline()
        if not line:
            raise RuntimeError("session A exited before claim: "+a.stderr.read())
        if line.strip() == "A_READY":
            break
        lines.append(line.strip())
    assert sorted(ids("\n".join(lines))) == [1,2], lines
    # A still holds row locks; B must skip both and acquire only the next two.
    b = run(sql("worker_b", 2))
    assert sorted(ids(b)) == [3,5], b
    a.stdin.write("ROLLBACK;\n\\q\n")
    a.stdin.flush()
    a.wait(timeout=15)
    assert a.returncode == 0
    # Rolled-back claims are available again; committed leases remain ineligible.
    c = run(sql("worker_c", 5))
    assert sorted(ids(c)) == [1,2], c
    assert run(sql("worker_d", 5)) == "", "fresh/held/future/completed rows must not be claimed"
    owners = run(f"SELECT right(queue_id::text,1),locked_by FROM {SCHEMA}.queue WHERE locked_by IS NOT NULL ORDER BY queue_id;")
    assert owners.splitlines() == ["1|worker_c","2|worker_c","3|worker_b","5|worker_b"], owners
    print("PASS: exact claim, concurrent SKIP LOCKED, rollback, committed leases, exclusions and empty queue")
finally:
    if a is not None and a.poll() is None:
        a.kill()
        a.wait(timeout=10)
    run(f"DROP SCHEMA {SCHEMA} CASCADE;")
