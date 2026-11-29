"""Compare a disposable replay catalog to the captured live catalog.

Reports differences; never marks migrations applied or changes a database.
The comparison is intentionally targeted, not full-schema parity.
"""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
baseline = json.loads((root / "supabase/verification/production_catalog_comparison_baseline_20261129.json").read_text())
replay = json.loads(Path(sys.argv[1]).read_text())

def by_identity(rows):
    result = {}
    for row in rows:
        key = (row["kind"], row["identity"])
        if key in result:
            raise ValueError(f"duplicate catalog identity: {key}")
        evidence = row["evidence"]
        # ACL order is not meaningful and role OIDs differ across databases.
        evidence["acl"] = sorted(evidence["acl"], key=lambda v: tuple(map(str, v)))
        result[key] = evidence
    return result

live, test = by_identity(baseline), by_identity(replay)
if len(live) != 31 or not test:
    raise SystemExit("catalog evidence incomplete")
report = []
for key in sorted(live.keys() | test.keys()):
    if key not in live:
        status, changes = "replay_only", {}
    elif key not in test:
        status, changes = "production_only", {}
    else:
        changes = {field: {"production":live[key].get(field), "replay":test[key].get(field)}
                   for field in sorted(live[key].keys() | test[key].keys())
                   if live[key].get(field) != test[key].get(field)}
        status = "different" if changes else "match"
    report.append({"kind":key[0],"identity":key[1],"status":status,"changes":changes})
for row in report:
    print(f'{row["status"]}\t{row["kind"]}\t{row["identity"]}\t{",".join(row["changes"])}')
counts = {status:sum(r["status"] == status for r in report)
          for status in ("match","different","production_only","replay_only")}
print(json.dumps(counts,sort_keys=True))
Path(sys.argv[2]).write_text(json.dumps({"counts":counts,"objects":report},indent=2)+"\n")
print("CATALOG_REPORT_GENERATED=PASS")
print("CATALOG_PARITY="+("PASS" if counts["different"]+counts["production_only"]+counts["replay_only"]==0 else "NOT_ESTABLISHED"))
print("MIGRATION_EXECUTION_PROVEN=false; DEPLOYMENT_AUTHORIZED=false")
