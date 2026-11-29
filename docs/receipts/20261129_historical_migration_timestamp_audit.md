# Historical malformed migration identifiers — read-only verification

Production project wepxlinwbjrkqdzkqpar, inspected 2026-11-29 UTC. Main base 1e70532e9684d003e0d7ce0b055fa7606508205f. 649 unique recorded identities; 585 have stored SQL statements, 64 have NULL statements. Nine legacy identities have impossible time components:
- 20260614205299 admin_change_log_foundation
- 20260805241000 prism_rosetta_v22_generation
- 20261110240000 bundle_decomposition_v1
- 20261110250000 step3_wavea_ledger_v1
- 20261110260000 title_hygiene_ledger_v1
- 20261110270000 content_projection_ledger_v1
- 20261110280000 unattributable_row_retirements_v1
- 20261110290000 bundle_decomposition_shape_needs_judgment_v1
- 20261110300000 dedupe_merge_ledger_v1

All nine corresponding repository SQL files were retrieved. Invalid times explain the dashboard's unknown timestamp display (inference from identifiers, not inspected dashboard implementation). Three have NULL stored SQL. Read-only comparison of those three source files against live catalog and bounded ledger counts:

- 20261110240000 (blob 2ea8bffbe6d9aa6f8d928ee8217fed807a847778): bundle_decomposition family registered; both expected tables, their columns, FKs, checks, primary keys and named indexes present. Source-link table has 927 rows across 582 minted entities and 122 bundles. Ledger mint counts clean_split 6, shared_site_split 89, needs_judgment 487; shell retirements 2, 38, 82 respectively.
- 20261110290000 (blob 97cb44457cbc3e3dc1e3aa19419663fdda3be237): live luminari_bundle_decompositions_shape_check validated, includes clean_split, shared_site_split, needs_judgment; 487 judged mint receipts and 82 judged shell-retirement receipts.
- 20261110300000 (blob 89facd0cfe2a73e138a128166eb30342fdfd2407): dedupe table, columns, expected FKs, unique key, status check and batch/cluster index present; 4,858 applied rows.

These observations verify current intended structures, not historical transaction execution or full correctness of every data row. No ledger records are fabricated or altered; no historical SQL replay. Other six have stored statements but their full effects were not audited in this pass. Remaining NULL-statement entries also require independent provenance review if needed.

Forward admission now requires a real calendar timestamp (including leap years, month length, valid hours/minutes/seconds, ASCII digits) in addition to existing immutable byte and identity checks. Historical baseline and held identifiers are deliberately grandfathered. No production SQL changes. The dashboard's historical Unknown labels remain intentionally preserved.
