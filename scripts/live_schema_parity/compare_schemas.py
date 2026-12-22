"""Compare two schema exports. Prints counts; writes names to a file when asked.

Usage: python compare_schemas.py LIVE BUILT [--names FILE] [--fail-on-missing]
"""
import argparse
import collections
import json

from schema_dump import compare, read_objects

parser = argparse.ArgumentParser()
parser.add_argument("live")
parser.add_argument("built")
parser.add_argument("--names")
parser.add_argument("--fail-on-missing", action="store_true")
args = parser.parse_args()
results = dict(zip(("missing_from_files", "only_in_files", "different"), compare(read_objects(args.live), read_objects(args.built))))
for label, keys in results.items():
    print(label, len(keys), dict(collections.Counter(key[0] for key in keys)))
if args.names:
    with open(args.names, "w", encoding="utf-8") as handle:
        json.dump(results, handle, indent=1)
if args.fail_on_missing and (results["missing_from_files"] or results["different"]):
    for label in ("missing_from_files", "different"):
        for key in results[label]:
            print(label, *key)
    raise SystemExit(1)
