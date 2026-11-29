# Viewfinder read-only query candidate

Live definition fingerprint: a9ca47aa11f4ce77b2560a912a8e3f2d. Base: 730ec1cfd560da837e65fb0c2ada7197d85434c5.

Production planner evidence (EXPLAIN, not ANALYZE):
```json
{
  "original": {
    "estimated_total_cost": 1625559.11,
    "reconciliation_relation_scan_nodes": 28
  },
  "candidate": {
    "estimated_total_cost": 62793.07,
    "reconciliation_relation_scan_nodes": 1
  }
}
```

The existing SELECT references the current civic object view eight times. Reuse one narrow, materialized CTE after canonical current-object ranking. All original consumer filters, sort expressions, limits, provenance fields, and output columns remain unchanged. Restrict only to the union of consumer predicates; never push filters into source ranking. The original LIMIT 1 orderings do not always break ties; a plan change could select a different tied row. Require nonempty exact multiset comparison and explicit coverage of alerts and all seven Colorado lookups with populated, provenance-bearing data, including ties, missing and competing values. The supplied comparison SQL is a read-only, disposable-database check; it does not establish real-data coverage by itself. No measured performance or output equivalence claimed. No materialized view replacement, cron change or production migration permitted by this proposal. Use a separate, tested forward deployment after verifying dependent objects and ACLs. Do not add these SELECT files to supabase/migrations.
