"""Fail when `supabase db lint` reports an error that is not on the known list.

Usage: supabase db lint --local --schema public --level warning 2>&1 \
         | python check_lint_against_known.py [--known FILE]

Ask for warnings too: at `--level error` the tool prints nothing when only
warnings exist, which looks the same as a lint that never ran.

The list names each function, how many overloads fail, and the exact messages.
It also fails when a listed function stops failing, so the list only shrinks.
"""
import argparse
import collections
import json
import re
import sys
from pathlib import Path


def findings(text):
    """Count (function, message) pairs in the lint output."""
    start = re.search(r"^\[", text, re.M)
    if start is None:
        if "No schema errors found" in text:
            return collections.Counter()
        raise SystemExit("lint printed no result")
    report, _ = json.JSONDecoder().raw_decode(text[start.start():])
    return collections.Counter(
        (entry["function"], issue["message"])
        for entry in report
        for issue in entry["issues"]
        if issue["level"].startswith("error")
    )


def known(path):
    rows = [line.split("\t") for line in path.read_text(encoding="utf-8").splitlines() if line and not line.startswith("#")]
    return collections.Counter((function, message) for function, message in rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--known", type=Path, default=Path(__file__).with_name("known_broken_functions.tsv"))
    args = parser.parse_args()
    found, listed = findings(sys.stdin.read()), known(args.known)
    for label, extra in (("new error", found - listed), ("listed but no longer failing, remove it", listed - found)):
        for function, message in extra.elements():
            print(f"{label}: {function}: {message}")
    print(f"{sum(found.values())} errors found, {sum(listed.values())} listed")
    raise SystemExit(found != listed)


if __name__ == "__main__":
    main()
