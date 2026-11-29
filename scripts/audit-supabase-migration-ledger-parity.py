from __future__ import annotations

import csv
import hashlib
from collections import defaultdict
from pathlib import Path
from forward_migration_inventory import read_forward

PRODUCTION_RECEIPTS = (
    Path("supabase/verification/production_migration_receipts_20260829.tsv"),
    Path("supabase/verification/production_migration_receipts_20260909_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20260910_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20260912_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20260913_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20260914_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20260930_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20261007_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20261015_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20261017_addendum.tsv"),
    # Exact Supabase-assigned identity for the installed October 8 Viewfinder SQL.
    Path("supabase/verification/production_migration_receipts_20261018_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20261028_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20261115_addendum.tsv"),
    Path("supabase/verification/production_migration_receipts_20261128_checkpoint_addendum.tsv"),
)
# executable_md5 is exported from each ordered production statement array by
# trimming trailing whitespace, restoring a missing top-level terminator,
# joining statements with one blank line, and ending the file with one newline.
# The sole comment-only receipt (20260517000000) intentionally gets no terminator.
APPROVED_REPOSITORY_ONLY = {
    # Tribal council gate v1 (council-owned Recognition Atlas pages:
    # sections, fields, decisions, letters, access log). Repository-only
    # pending the separately approved production installation that
    # follows the merge. Exact Git blob pinned; no production
    # installation or ledger rewrite is implied by this entry.
    "20261127100000": (
        "20261127100000_tribal_council_gate_v1.sql",
        "b37fd646138120caac8bc32de53f72cb36f5a0e1",
    ),
    # Tribal TDHE crosswalk (tribe <-> housing entity pairs
    # from the BIA TDHE contact list; v7 hand-check-gated clean
    # set of 314 rows). Repository-only pending the separately
    # approved production installation that follows the merge.
    # Exact Git blob pinned; no production installation or
    # ledger rewrite is implied by this entry. (Head placement:
    # keeps this registration in a region other branches have
    # not touched, per the 2026-11-20 dedupe merge lesson.)
    "20261120150000": (
        "20261120150000_tribal_tdhe_crosswalk_v1.sql",
        "2fac58a2b8fd5bc785d53c62f82177413e996b3f",
    ),
    # Dedupe merge ledger (duplicate catalog record merges:
    # one row per absorbed entity, full row snapshots for
    # mechanical reversal). Repository-only pending the
    # separately approved production installation that follows
    # the merge. Exact Git blob pinned; no production
    # installation or ledger rewrite is implied by this entry.
    # (Placed at the head of the dict: this branch forked before
    # the 2026-11-18/19 registrations landed mid-dict on main,
    # and a head placement keeps the two registration sets in
    # disjoint merge regions.)
    "20261110300000": (
        "20261110300000_dedupe_merge_ledger_v1.sql",
        "89facd0cfe2a73e138a128166eb30342fdfd2407",
    ),
    # Gate B Kernel 1 alerting substrate (alert_subscriptions /
    # alert_events / alert_delivery_log, exactly as the drizzle
    # schema already declared them; no CREATE TABLE ever existed).
    # Repository-only pending the separately approved production
    # installation that follows the merge. Exact Git blob pinned;
    # no production installation or ledger rewrite is implied by
    # this entry. (Placed directly after the dedupe entry, NOT at
    # the head of the dict: the TDHE registration sits at the head
    # on main, and two registrations at the identical head anchor
    # collide — verified on merged trees 2026-11-20. This spot
    # keeps the sets disjoint.)
    "20261120203000": (
        "20261120203000_gateb_k1_alerting_substrate.sql",
        "14f098a9042b9d41f9fea029da9615c32d64e768",
    ),
    # Gate B Kernel 2 signal publications (the publication-act
    # record: one row per publish act on a promoted signal).
    # Repository-only pending the separately approved production
    # installation that follows the merge. Exact Git blob pinned;
    # no production installation or ledger rewrite is implied by
    # this entry. (Placed directly after the Kernel 1 entry, a
    # region no other registration uses.)
    "20261120210000": (
        "20261120210000_gateb_k2_signal_publications.sql",
        "ce73a06c1226675429b05872aa1927d04c58f55d",
    ),
    "20260501203517": (
        "20260501203517_fresh_branch_signal_severity_foundation.sql",
        "8a13b1a07ae5c0b897392fe400e052e1bda2e48d",
    ),
    "20260505074840": (
        "20260505074840_detected_signals_foundation.sql",
        "dd88267df7e1e793e1416356296868a2f9f935f6",
    ),
    "20260505074842": (
        "20260505074842_retire_incompatible_atlas_signal_chain.sql",
        "4023ec7c649a9939dacb1e8b9a53565759569423",
    ),
    "20260513200123": (
        "20260513200123_harden_analysis_snapshots_fresh_replay.sql",
        "81ef2c910c3ce9544e2d8e50b62d9b6fd263da77",
    ),
    "20260612180130": (
        "20260612180130_corpus_import_queue_foundation.sql",
        "905e29ca31062385790d88b9f7b55e6a2afb3777",
    ),
    "20260614205299": (
        "20260614205299_admin_change_log_foundation.sql",
        "8c1fb68fdd2cf6adaf7309bae4121ce5df8cb487",
    ),
    "20260724155641": (
        "20260724155641_civic_genome_family_bill_foundation.sql",
        "1fa0a341cd6d404702a90f42859e0571a1717e7d",
    ),
    "20260727012910": (
        "20260727012910_family_momentum_snapshot_foundation.sql",
        "b4e768c3b3162b1a71d7dba41a72d26a09a5cc59",
    ),
    "20260729111825": (
        "20260729111825_coordinate_enrichment_queue_foundation.sql",
        "e361c9db041ab717358fa368faf221939f3fb356",
    ),
    "20260729150407": (
        "20260729150407_data_stream_registry_foundation.sql",
        "ec6b7b9eb398fa18d0dea2a6149b2a271559692c",
    ),
    "20260729150408": (
        "20260729150408_atlas_stream_tables_foundation.sql",
        "14ac09651474f9265c3a1a3fa04f9677e6418c18",
    ),
    "20260729154228": (
        "20260729154228_ingest_runs_foundation.sql",
        "35f7c0ff86b9ed090106a239c528648a805c22a5",
    ),
    "20260729164259": (
        "20260729164259_state_enriched_directory_foundation.sql",
        "f2b00eefe0870c427c2230262019c7319ad727a3",
    ),
    "20260729165153": (
        "20260729165153_registry_jurisdiction_program_foundation.sql",
        "24e8e1107d2354712614d9f094816ea10d840238",
    ),
    "20260730093430": (
        "20260730093430_world_index_tables_foundation.sql",
        "7088dbbee9bcf6846d5cd2952c9f9e2d93930343",
    ),
    "20260731091000": (
        "20260731091000_civic_genome_event_foundation.sql",
        "491c84ba8ec0d50f16e32a68ceae2b2d265c4b97",
    ),
    "20260731092500": (
        "20260731092500_bill_lineage_edge_foundation.sql",
        "b93028c22bf0659e2b335b07c7f3b78e271d15a4",
    ),
    "20260731194000": (
        "20260731194000_notifications_foundation.sql",
        "ac310c326f1d3638c08ad3943ed4ccb51bd51f07",
    ),
    "20260801070000": (
        "20260801070000_math_engine_base_foundation.sql",
        "0e027bbbec7c2ccd37db572e5e140737e115d289",
    ),
    "20260806035000": (
        "20260806035000_share_links_foundation.sql",
        "4ff031128af02bd5e64da1ee4043f6e2a517dec5",
    ),
    "20260806042500": (
        "20260806042500_atlas_lighthouse_bridge_foundation.sql",
        "02372fd6ab1da33a90adf2c21d1cd1f9a9240b84",
    ),
    "20260807053000": (
        "20260807053000_case_narratives_foundation.sql",
        "3ae1b076492977d6307abcc3facf0b3c9769d823",
    ),
    "20260807154000": (
        "20260807154000_legacy_case_ledgers_foundation.sql",
        "08351c7eada3b7dac37de2b26969020f7baaa584",
    ),
    "20260807170000": (
        "20260807170000_documents_upload_compatibility_foundation.sql",
        "fc2bc2686415ea1b71c9033c95ecb92c07a5fd89",
    ),
    "20260808200000": (
        "20260808200000_batch_rerun_runs_foundation.sql",
        "14cc49409131e491aa59e6b8183c35e751fc71c0",
    ),
    "20260809130000": (
        "20260809130000_case_workflow_tables_foundation.sql",
        "9af9eb8ffa3712d179ebc947febe9d7a8bbf7eab",
    ),
    "20260810070000": (
        "20260810070000_registry_resource_realms_foundation.sql",
        "57f246fba48a7cc9c5da5652b6b10339eb6c58d2",
    ),
    "20260815060000": (
        "20260815060000_canonical_problem_instances_foundation.sql",
        "0b4423aa1c91d31ecc4134f4ba4c0f002759ba7f",
    ),
    "20260815075930": (
        "20260815075930_findings_coverage_foundation.sql",
        "6c9acc4134c285368cf8c4a410b80c172f88ecee",
    ),
    "20260815075950": (
        "20260815075950_filing_catalog_tables_foundation.sql",
        "3e44fc804f6a22601f60b1792e3b719d35bb7267",
    ),
    "20260815080020": (
        "20260815080020_signal_registry_foundation.sql",
        "fd89ea14c9f32fec836474c1370d547e7ef637b9",
    ),
    "20260815081100": (
        "20260815081100_runtime_legal_library_foundation.sql",
        "bf4512eaf1affc72f2b24f7af8593d27f18feea0",
    ),
    "20260815081130": (
        "20260815081130_case_surface_tables_foundation.sql",
        "ecafec1f6885d269c49f3688474271a2114f9d8b",
    ),
    "20260816063000": (
        "20260816063000_visibility_legacy_tables_foundation.sql",
        "81dff222f69ead95cab1b986c79142ffcd84f3e6",
    ),
    "20260816124000": (
        "20260816124000_legacy_signal_graph_tables_foundation.sql",
        "9a6926fd4631e20199405071008bf8d9fec2c514",
    ),
    "20260817070000": (
        "20260817070000_enforcement_intelligence_tables_foundation.sql",
        "09f0458bab163c60d83a9202c8b2d92037d3585b",
    ),
    "20260817194630": (
        "20260817194630_knowledge_backbone_tables_foundation.sql",
        "a9dc18c83c9109569d469ec72ac504c89f38cc3d",
    ),
    "20260815040500": (
        "20260815040500_rosetta_structural_correctness_reconciliation.sql",
        "79515b62a48d5fc865048276073f1f633fe4402e",
    ),
    "20260815140500": (
        "20260815140500_prism_rosetta_v23_generation.sql",
        "a98571ecb82ae4638cf0f496f387787789087f56",
    ),
    "20260818084500": (
        "20260818084500_prism_domain2_legal_pattern_pullthrough.sql",
        "34abda022c0159764a158816c737b7bb1ed426a1",
    ),
    "20260818090000": (
        "20260818090000_domain2_current_prism_generation.sql",
        "1666a2d30880efbffeeca0b58f1a1482d212bccb",
    ),
    "20260818095500": (
        "20260818095500_signal_architecture_runtime_projection_truth.sql",
        "ae8966e23ecc2f13a3fc8255def2a75623ba3270",
    ),
    "20260818210000": (
        "20260818210000_canonical_core_read_boundary.sql",
        "f13271ce76999f21521aaddf9bbfffe47bfa2d88",
    ),
    "20260820063000": (
        "20260820063000_civic_genome_prism_rosetta_stale_context_supersession_v1.sql",
        "5d2f0890b94431bc46076456309cdd4dda67c2d0",
    ),
    "20260821051200": (
        "20260821051200_civic_genome_prism_rosetta_stale_context_sweeper_v2.sql",
        "3a4ec5bec743a0711f621deafcba29f560e05039",
    ),
    "20260821093830": (
        "20260821093830_intake_provenance_tables_foundation.sql",
        "12b9684886916ecb02a80c9e06a5221b76d2b0f9",
    ),
    "20260821123000": (
        "20260821123000_lighthouse_private_client_read_lockdown_v1.sql",
        "0480f8c4eb9976059459fec5de7b3d89f6faaa6a",
    ),
    "20260821123100": (
        "20260821123100_lighthouse_private_client_read_lockdown_policy_completion_v1.sql",
        "f65f8d4a736ae13609902eb75d0da0f2803ca60c",
    ),
    "20260821235951": (
        "20260821235951_atlas_domain3_integrity_review_projection.sql",
        "612ad13348694ecd03a3b801a1d04d5424026848",
    ),
    "20260822002000": (
        "20260822002000_fix_runtime_active_uploads_lifecycle_v1.sql",
        "0e8c84ac2b00c95964b1f7d22db2cd1b11e624ac",
    ),
    "20260822003000": (
        "20260822003000_upload_sessions_foundation.sql",
        "d8bb9f5525283c526b27c8e82d4c425c3fa17fe8",
    ),
    "20260822012500": (
        "20260822012500_atlas_domain3_integrity_review_projection_verify.sql",
        "9358b4216dd449499b08e8facb901a9e61f7164d",
    ),
    "20260822055000": (
        "20260822055000_signal_artifact_case_links_v1.sql",
        "d5e994db936c5e5e4f5d3e3dc7dd7ee95f49790b",
    ),
    "20260822055100": (
        "20260822055100_signal_artifact_case_links_intake_index_v1.sql",
        "579e1b5599c5ee2bfe3abe4f02a6fbe3bf6d229b",
    ),
    "20260822203000": (
        "20260822203000_lighthouse_case_status_canonical_default.sql",
        "07150814d2ddd32aa41c0611408a4ed92478a37a",
    ),
    "20260826130000": (
        "20260826130000_foia_reference_stubs_foundation.sql",
        "841ed793c9ce734b4aed610e471dc19c5b8f709a",
    ),
    "20260829093000": (
        "20260829093000_lighthouse_case_detail_client_lockdown.sql",
        "26b8d745885d08a00b2cbeab2fb9ce3604d52058",
    ),
    "20260829094000": (
        "20260829094000_legacy_function_resolution_bridges.sql",
        "6f19e36456805bbf753c5e25f24d4eddd6ae6681",
    ),
    "20260905080000": (
        "20260905080000_strip_docx_markup_from_corpus_candidates.sql",
        "69b2e75477c9f07d69e8b07f4f9a1508d51270da",
    ),
    "20260905100000": (
        "20260905100000_case_resource_links.sql",
        "9fd6948fd7a04a0303ced0052928ee30cdabbed1",
    ),
    "20260909012008": (
        "20260909012008_live_data_signal_review_hardening.sql",
        "fde19c96d37041d86740f471381ced4bb9782bba",
    ),
    "20260909012009": (
        "20260909012009_rosetta_convergence_service_role_grant.sql",
        "76e88513649508067c77e2fdce1555e281d109ed",
    ),
    "20260909142600": (
        "20260909142600_lighthouse_compat_type_preflight.sql",
        "76cb27d46c791e95f8f0d7a0b383837d602c2fad",
    ),
    "20260909142800": (
        "20260909142800_lighthouse_pattern_identity_preflight.sql",
        "34f215ef4502d5b449595136348f47ab4701d666",
    ),
    "20260909142900": (
        "20260909142900_lighthouse_legacy_runtime_preflight.sql",
        "bfa46225a2de8f4fc31ebd13819e245bfebfb620",
    ),
    "20260909142930": (
        "20260909142930_lighthouse_pattern_type_key_preflight.sql",
        "3949bd7193e32feb11823ffc9981f6531aa4d82c",
    ),
    "20260909143000": (
        "20260909143000_lighthouse_runtime_postgres_contract_v1.sql",
        "288d613674d5545f7673eadc08430ce26bcff089",
    ),
    # Forward migration pending production application through the normal
    # Supabase deployment gate.
    "20260915070000": (
        "20260915070000_docket_prefix_subsidiary_failure_reconcile.sql",
        "6beb3ff76c5cf26adc7963cc99dda2bb1ed92667",
    ),
    # Docket live-authority lock pending production application through the
    # normal Supabase deployment gate.
    "20260930170000": (
        "20260930170000_docket_operational_authority_lock.sql",
        "2b6681b47d7fb8a4b5da8e31f6aadddd931edd0c",
    ),
    # Docket lineage authority repair migrations pending production application
    # through the normal Supabase deployment gate.
    "20261001030640": (
        "20261001030640_civic_genome_predecessor_claim_index.sql",
        "9875a001f7e5f5e272ed01221913264815d7970e",
    ),
    "20261001033000": (
        "20261001033000_docket_lineage_leaf_index_probe.sql",
        "5210ccef9bd0c6d7f425318c4c04d7aec2b29aff",
    ),
    "20261001230000": (
        "20261001230000_finalize_docket_lineage_authority_handoff.sql",
        "f0c315d66d8e3bbbdf310ee7f12189056b5261f7",
    ),
    # LegiScan quota-safe repair remains repository-only, not installed in
    # production. This exact Git blob includes bounded current-window joins
    # validated against live read-only eligibility probes (2026-10-19).
    "20261002060000": (
        "20261002060000_legiscan_public_api_budget.sql",
        "e518dbbf10c3178c105bdd32126c0f3ce5307037",
    ),
    "20261002061000": (
        "20261002061000_docket_quota_safe_current_window.sql",
        "33b9d4aa115696877d5a0c6288ba9d9563deca3f",
    ),
    # Docket ZIP source-admission release candidate is repository-only.
    # Exact Git blob pinned; no production installation or ledger rewrite.
    # This is NOT a waiver for migration acceptance, runtime admission,
    # or separately authorized ZIP import.
    "20261104084300": (
        "20261104084300_docket_legiscan_bulk_source_admission_v1.sql",
        "c880ce81dd7fd76db0f5a4fd865b17b6d77867e3",
    ),
    # Forward-only hardening follows the exact first archive receipt migration
    # already installed in disposable Preview; never rewrite that first blob.
    # Still repository-only, pending separately approved production installation.
    "20261104090500": (
        "20261104090500_docket_legiscan_receipt_append_only_acl.sql",
        "ebc539dfb4b3ce35b81c10460c27d0c00141bb77",
    ),
    # 20260920221500 (forward class-first Legal Library read model) was
    # quarantined to supabase/migration_archive/unapplied_20260930/ on
    # 2026-11-14: it was never applied to production (superseded by the
    # 20261020 materialization) and applying it onto production fails
    # (SQLSTATE 42809, the catalog is a materialized view). The model is
    # preserved in the archive; production application would require a
    # rewritten migration, not this file.
    # Catalog site projection v1 (PR #791): registers the
    # catalog_site_projection document family and creates the
    # projection link table. Repository-only pending the separately
    # approved production installation that follows the merge.
    # Exact Git blob pinned; no production installation or ledger
    # rewrite is implied by this entry.
    "20261109211500": (
        "20261109211500_catalog_site_projection_v1.sql",
        "775d8933024c6c2509922cdbaee375f6d6e33719",
    ),
    # Gov office projection v1: registers the gov_office_projection
    # document family and creates the anchor-office projection link
    # table. Repository-only pending the separately approved
    # production installation that follows the merge. Exact Git blob
    # pinned; no production installation or ledger rewrite is
    # implied by this entry.
    "20261110160000": (
        "20261110160000_gov_office_projection_v1.sql",
        "9d2b3ae281ef25afd3c9a2abb455e2949be745f1",
    ),
    # Catalog remainder projection v1: registers the
    # catalog_remainder_projection document family and creates the
    # luminari_catalog_remainder_source_rows link table for the
    # step-4 projection of classified catalog rows step 1 could not
    # turn into sites. Repository-only pending the separately
    # approved production installation that follows the merge.
    # Exact Git blob pinned; no production installation or ledger
    # rewrite is implied by this entry.
    "20261110213000": (
        "20261110213000_catalog_remainder_projection_v1.sql",
        "09073c3a39cdb808abf1dd89e000916e06e8f54e",
    ),
    # Naming repair ledger v1: creates the luminari_naming_repairs
    # ledger the naming-repair runner writes before renaming
    # held-for-naming catalog entities to the proven names carried
    # by their own source rows. No document family is registered —
    # the repair inserts no entities. Repository-only pending the
    # separately approved production installation that follows the
    # merge. Exact Git blob pinned; no production installation or
    # ledger rewrite is implied by this entry.
    "20261110220000": (
        "20261110220000_naming_repair_ledger_v1.sql",
        "ffbf15e4fe3dea99c1945384b353653895e4f212",
    ),
    # Category pass ledger v1: creates the
    # luminari_category_pass_classifications ledger the category
    # pass runner writes before classifying remainder-population
    # entities (deterministic tiers R2 / R3a-workbook / R4,
    # fidelity-gated). The guarded individual-review revision table
    # is not touched and no document family is registered — the
    # pass inserts no entities. Repository-only pending the
    # separately approved production installation that follows the
    # merge. Exact Git blob pinned; no production installation or
    # ledger rewrite is implied by this entry.
    "20261110230000": (
        "20261110230000_category_pass_ledger_v1.sql",
        "1669d69a537e156df0614226ea5fc77dc65bc716",
    ),
    # Bundle decomposition v1: registers the bundle_decomposition
    # document family and creates the decomposition link table
    # (luminari_bundle_decomposition_source_rows) and ledger
    # (luminari_bundle_decompositions) for splitting catalog bundle
    # entities into one entity per constituent program name.
    # Repository-only pending the separately approved production
    # installation that follows the merge. Exact Git blob pinned;
    # no production installation or ledger rewrite is implied by
    # this entry.
    "20261110240000": (
        "20261110240000_bundle_decomposition_v1.sql",
        "2ea8bffbe6d9aa6f8d928ee8217fed807a847778",
    ),
    # Step-3 wave A pin ledger (creates luminari_step3_wavea_pins only).
    "20261110250000": (
        "20261110250000_step3_wavea_ledger_v1.sql",
        "d4a6675c4a6e4796251fba8ce16a9b0f34a4e9f5",
    ),
    # Title hygiene ledger (creates luminari_title_hygiene_repairs
    # only). Repository-only pending the separately approved production
    # installation that follows the merge. Exact Git blob pinned; no
    # production installation or ledger rewrite is implied by this
    # entry.
    "20261110260000": (
        "20261110260000_title_hygiene_ledger_v1.sql",
        "8db8db82096920337091d5c0bef645905a293e47",
    ),
    # Content projection ledger (creates
    # luminari_content_projection_repairs only). Repository-only
    # pending the separately approved production installation that
    # follows the merge. Exact Git blob pinned; no production
    # installation or ledger rewrite is implied by this entry.
    "20261110270000": (
        "20261110270000_content_projection_ledger_v1.sql",
        "1e3a13af4194ef14ae0de43426ad5614ab8e550c",
    ),
    # Unattributable-row retirements ledger (creates
    # luminari_unattributable_row_retirements only). Repository-only
    # pending the separately approved production installation that
    # follows the merge. Exact Git blob pinned; no production
    # installation or ledger rewrite is implied by this entry.
    "20261110280000": (
        "20261110280000_unattributable_row_retirements_v1.sql",
        "4361de8b83e7bc113578e822e60850411d0fce37",
    ),
    # Bundle decomposition judged-shape admission (widens the
    # luminari_bundle_decompositions shape check to include
    # 'needs_judgment' for decomposition waves 2+3). Repository-only
    # pending the separately approved production installation that
    # follows the merge. Exact Git blob pinned; no production
    # installation or ledger rewrite is implied by this entry.
    "20261110290000": (
        "20261110290000_bundle_decomposition_shape_needs_judgment_v1.sql",
        "97cb44457cbc3e3dc1e3aa19419663fdda3be237",
    ),
    # 2026-11-18 user-approved forward-only Docket lifecycle-history lookup
    # correction. Exact Git blob is locked here so pending SQL cannot drift
    # before independently reviewed/receipt-bound production installation.
    # This entry does not waive the migration install or acceptance gate.
    "20261118010000": (
        "20261118010000_docket_history_sha256_scoped_lookup.sql",
        "5fd4e1c06571431c3ea8c321d716591fabe6d7fe",
    ),
    # 2026-11-18 forward-only Docket -> Genome scoped trigger proposal.
    # Repo-only until separately certified/approved production install.
    # Pin the immutable Git blob, and DO NOT mark installed in the ledger.
    # The live source trigger functions must also pass the distinct SHA256
    # preflight in this SQL file before any production DDL is permitted.
    "20261118063000": (
        "20261118063000_docket_genome_trigger_indexed_scope.sql",
        "9dec655da0368ed382dd8c8941582d44a8b2d717",
    ),
    # Public Docket corpus browse/read indexes, repository-only until
    # explicitly reviewed and approved for production installation.
    "20261118090000": (
        "20261118090000_docket_corpus_indexed_public_read.sql",
        "c7142606f1d5e84415d717e7dca71413c9f72801",
    ),
    # Docket action-date ordering and provider session-currentness substrate.
    # Repository-only until exact-head review, migration replay, and separate
    # production installation approval. This pin does not mark it installed.
    "20261119010000": (
        "20261119010000_docket_history_session_ordering.sql",
        "efdea9e78157fb0299fe5111b35f0101bbe21a2b",
    ),
    # Follow-up function search_path hardening, applied as a separate
    # forward-only receipt after the post-install security advisor flagged it.
    "20261119052953": (
        "20261119052953_docket_history_action_date_search_path.sql",
        "6f9a7827d362fad231b2f42b5649697d9688c9bb",
    ),
    # Genome version-spine no-op guard. Repository-only pending the
    # separately approved production migration; pin the exact SQL blob and
    # do not imply that the trigger change is installed in production.
    "20261119110000": (
        "20261119110000_docket_genome_spine_noop_update_guard.sql",
        "2d5af7a6b42b244632556073a7df5dab81050dc8",
    ),
    # Restored production migration (legal authority catalog
    # materialized view). Applied in the live production ledger on
    # 2026-10-20 and verified there first-hand 2026-11-11, but absent
    # from the frozen TSV receipt exports above — so from this
    # audit's snapshot it is repository-only, the same posture as
    # the two entries above. The migrations-dir file restores
    # Supabase's live drift parity; its only divergence from the
    # ledger bytes is the pg_cron capability guard on the final
    # schedule call (mirrors 20261008165231), so fresh replay and
    # preview branches without pg_cron do not abort.
    "20261020111915": (
        "20261020111915_materialize_legal_authority_catalog_v2_20261020.sql",
        "7202fedb8b7cf1ba67a40a994797e4f54b010b9d",
    ),
    # Docket detail derived-work outbox candidate. Repository-only until its
    # migration is separately reviewed and approved for production installation.
    "20261120193000": (
        "20261120193000_docket_bill_detail_derived_work_outbox_v1.sql",
        "16caebd41d23309d2299260166a180b0d6561930",
    ),
    # No bare amendment (trigger refusing base-less amendment versions) and
    # the hold of the 16,622 legacy base-less queue rows. Both were applied
    # to production Lighthouse on 2026-11-21 as direct SQL on Alexander's
    # explicit yes, outside the migration ledger; the installed trigger body
    # matches this file (prosrc md5 aaaa65b0d5ad3f18c6db9ad5b77e9f21).
    # Exact Git blobs pinned; no ledger rewrite is implied by these entries.
    "20261121110000": (
        "20261121110000_no_bare_amendment_v1.sql",
        "1f8c37ee2097155b53af4268aa3dc1e179b803d2",
    ),
    "20261121113000": (
        "20261121113000_hold_bare_amendment_queue_v1.sql",
        "b2bb3e4b5cf634a30d5f84d78f0fae176774cc89",
    ),
    # Amendment base from evidence (name naming the base, bill number required,
    # dates only to break ties, contested bases held; Option A, 2026-11-22).
    # Repository-only pending Alexander's explicit production yes.
    # Exact Git blob pinned; no production installation or ledger rewrite.
    "20261122120000": (
        "20261122120000_docket_amendment_base_evidence_v1.sql",
        "fc248f681b8f4c05f61137cb5d830381592c7fea",
    ),
    # 2026-11-23 repository-only pending separately approved production install.
    "20261123190000": (
        "20261123190000_genome_rosetta_certification_receipt_v1.sql",
        "cd2997957761fc2653ca7e4fed41b917f4f6147d",
    ),
    # 2026-11-23 repository-only pending separately approved production install.
    "20261123200000": (
        "20261123200000_docket_activation_claim_order_index.sql",
        "f4dff25a85bf00a2934a36a04b47775a022eca21",
    ),
    # 2026-11-24 security advisor lockdown; repository-only pending approved install.
    "20261124060000": (
        "20261124060000_signal_function_public_execute_lockdown.sql",
        "b00ec4be5a7973eda96ede4ce6286afbec2fdd63",
    ),
    # 2026-11-24 actor layer step 1 (bill sponsors); repository-only pending approved install.
    "20261124070000": (
        "20261124070000_docket_bill_sponsor_v1.sql",
        "91a39574ac2b2dfef9464dba99438dbb31377af8",
    ),
    # 2026-11-24 actor layer step 2 (roll calls, votes); repository-only pending approved install.
    "20261124080000": (
        "20261124080000_docket_roll_call_v1.sql",
        "8382d261b0114b95482093fea7213e89dd312a34",
    ),
    # 2026-11-24 actor layer step 3 (bill supplements); repository-only pending approved install.
    "20261124090000": (
        "20261124090000_docket_bill_supplement_v1.sql",
        "95fa35f020bc8fff60f522b3eb16aefcf724e5fb",
    ),
    # 2026-11-24 tribal leadership snapshots (dated BIA directory pulls); repository-only pending approved install.
    "20261124100000": (
        "20261124100000_tribal_leadership_snapshot_v1.sql",
        "08a21ad27b7daca1a40f12b74ad8e94ba2b6b1f5",
    ),
    # 2026-11-24 Native Nations registry and raw site capture; repository-only pending approved install.
    "20261124110000": (
        "20261124110000_native_nation_site_capture_v1.sql",
        "0ea18539b5640d7fdd2d376d8b0d8c05aae79ab7",
    ),
    # 2026-11-25 expression index for civic_genome_bill source_bill_id lookups; repository-only pending approved install.
    "20261125080000": (
        "20261125080000_civic_genome_bill_source_bill_id_index.sql",
        "8e347ff9c6c9161aa426bd1dec7c70e714bea083",
    ),
    # 2026-11-25 history lookup rewritten from full hash join to indexed lateral; repository-only pending approved install.
    "20261125090000": (
        "20261125090000_genome_history_existing_lookup_lateral.sql",
        "9c0d5c155675897f8d4b0138c479f3635954acd5",
    ),
    # 2026-11-25 BIA tribal government offices into gov_offices + catalog projection; repository-only pending approved install.
    "20261125120000": (
        "20261125120000_tribal_government_offices_v1.sql",
        "efaf7b5a72f72d39b3284f0add12ad64d6c91bd5",
    ),
    # LegiScan paid-fallback reservation v2. The function was applied to
    # Lighthouse before this file was committed (version 20261127060806).
    # The frozen production receipt snapshot does not list that version, so
    # parity pins the exact git blob. This entry does not rewrite the
    # production ledger and does not change the SQL bytes.
    "20261127060806": (
        "20261127060806_legiscan_reserve_with_protected_reserve_v2.sql",
        "fc17b324546701ea2f1ffa13cf99d6079772939e",
    ),
    # 2026-11-27 Entrance package (entrance_profiles self-declared worker
    # entrance + agent_entrances disembodied-door ledger; users untouched).
    # Repository-only pending the separately approved production
    # installation that follows the merge. Exact Git blob pinned; no
    # production installation or ledger rewrite is implied by this entry.
    "20261127120000": (
        "20261127120000_entrance_profiles_v1.sql",
        "d95066c3e6bd94cb1c77120af263a2c51758e12c",
    ),
}

SOURCE_CONTROLLED_APPLICATION_RECEIPTS = {
    # Four-view permission retirement applied and read back on 2026-10-17.
    "20261017000912": (
        "0dcc197ff30adf74f88ed4d358f572dd",
        "1fc17005d93bd6ece8b50614da58a4fa82cd71cf",
    ),
    # Production ledger reconciliation captured 2026-09-30.
    # These files are the source-controlled SQL corresponding to the exact
    # production migration identities restored from supabase_migrations.
    "20260918162308": (
        "ac2b0c2c0cf6a0332611b110a93ad07b",
        "3d919b94f17e5509d4610610c9518d04a1616f7e",
    ),
    "20260918172503": (
        "a8a8f07c208305e2e5bd35df13981fb1",
        "24f60f2c1863adc00094ef43c63c6bbec89a0f53",
    ),
    "20260918214924": (
        "1211dd669f36a6a56621a39d7b99ede1",
        "4ab843418dd191d76492c3e4aa63b6a731726b80",
    ),
    "20260919070543": (
        "6393d8135c72d8ca64c4eae84b658757",
        "53251a99b3cec91094febb149b218725b4ead0a8",
    ),
    # Native integration receipt read from production on 2026-09-12. Ordered
    # statement boundaries differ from the source file; SQL tokens are identical.
    "20260911201534": (
        "b2bb07c8e9ca2ce5d2005c520df8c234",
        "1516354fbe0818f3c96e605927e51888bf0d1d7c",
    ),
    "20260829105026": (
        "7d48c98ebf0c263f41446acfa4c6a6eb",
        "8649acbf35650b172adbde5eecb95afe03bed934",
    ),
    "20260509001402": (
        "bb3b4546c4257014a49a8cef5dea77e0",
        "1f0eb57d456e7f240e43c09f7b0759bdbd200ae0",
    ),
    "20260513200136": (
        "cf445df3da67240166927ad737f9ea75",
        "2e993338680b95caac9ae08c7b4a4b14426e4726",
    ),
    "20260513200250": (
        "b35feafe3cc54edfe240be1fc1a34570",
        "56acd505d15f5dfd5f22ef5cba53d47716653c10",
    ),
    "20260516063117": (
        "6c7b42e71d68aa2d1025a5f0e3f2045f",
        "56b9712aa63e208e78e1c1fe7ad906fd9d8a5fb0",
    ),
    "20260516064719": (
        "1cec5eb0917b2a80b8234ca46cc8d98c",
        "7be1047b3f43c6df60c7a38043a77967f7c100b4",
    ),
    "20260516071114": (
        "5846eca378a24056151f30997f6b4151",
        "dd03054d02c543d9a04741b5ed5405a6ab6c849e",
    ),
    "20260516072055": (
        "ac36f23bb5d4abd0818381782410676a",
        "e5e74c5e9691cb255f43e116bd98403e6e7cb113",
    ),
    "20260516095820": (
        "dd6c1b377719180ed6a225ac2a029388",
        "a89e04f230d5faed18c7d8a751b3af41890af580",
    ),
    "20260516115041": (
        "018823b4cfaebf922d1825fe0fc4c664",
        "0776c81fcd6030163e6639496594b28e9d7b0ea8",
    ),
    "20260517141106": (
        "4f06203bcd507e1fa0064f04bce72fcc",
        "fde82d251c27f4a5834362666f73ef1c620aa8de",
    ),
    "20260517141117": (
        "4f06203bcd507e1fa0064f04bce72fcc",
        "fde82d251c27f4a5834362666f73ef1c620aa8de",
    ),
    "20260525232050": (
        "30522a5138995d21c138fd1b261f83e9",
        "9f39b32cc325e529053e5b62a85ff2fd80fd76a4",
    ),
    "20260525232233": (
        "6345172cd9f28376083c293e8ef13a0d",
        "ae9601dbc9e9fcbf2cd67919bebae4573e7b91b7",
    ),
    "20260526055607": (
        "7542d445810e9db01a6a8d0c3033aa85",
        "c18589f1a9bc509b44b214ead34360636dded768",
    ),
    "20260526060031": (
        "c7578475d86576e152c2a810f5551f63",
        "2c6d63196c2a57a4aeecc0e4b9c014d6946783e5",
    ),
    "20260526210708": (
        "c634ef693ce496e0e0600af422f99a46",
        "94dcac806b51305e6df0fa5ddfefcbf5eccd68f8",
    ),
    "20260605225538": (
        "bb2c5dfb1d8a795bebd7e31f3f381b04",
        "96b9871767f732d7e4f0f7374549db250cbaa8d5",
    ),
    "20260609122541": (
        "5f4cdc18172b361ee9b014a11fae0b79",
        "ed1dd7f6ac9f109319fceb3522908d52cabd80e8",
    ),
    "20260613094359": (
        "8d1f8c3bb885a751822246caca87dc01",
        "caf7de12772918a3e99af904cf4af06e8abaea34",
    ),
    "20260613100249": (
        "debaf61da86603b4687379bd8b16d801",
        "f6e52c35b7a96c264e0b3877ecce897784f7b7f2",
    ),
    "20260729022336": (
        "551357d09585bc62520fa85f5043c511",
        "d1d1c7b5bc362f69c130adda3d27f1b9c210622d",
    ),
    "20260729110336": (
        "3fda3f180634c3d6d26e2f53a6e74465",
        "8d957dd6002f9b729682393c315fad18509ae57b",
    ),
    "20260730134202": (
        "7b7cedac8471435b59561a80856efa64",
        "fb3cf2d8dd48a1b4c0c007faa3956219ecb86ed9",
    ),
    "20260730215234": (
        "cd4e6b789c6d23b8ae7e9248282528a1",
        "70c15f85945a77a3ca0d82ca329d57481732f7b9",
    ),
    "20260731001606": (
        "8dd02007f118b4b10dbf83eb44861b07",
        "a0c5f1e4e788d28ebf1201758c7c41c36c8d3890",
    ),
    "20260731003903": (
        "d512d2c8670121eebc71972de6684812",
        "c2692754a86abc361fa2a612f1d0508a636169a5",
    ),
    "20260731005055": (
        "fe76430d43efe6491bc7a964c7689d5a",
        "0edfa8224d0d42308e62f5b50298aa38265e97eb",
    ),
    "20260731012842": (
        "9dd8cc9361ba1f56da1186946340c9da",
        "b90945c1957e261af07fcbfc0604be106b1c9178",
    ),
    "20260731184205": (
        "29d27053b4d8ecac927dc0e600087294",
        "2ed20f278cf948db41c10566aefb616de19d902b",
    ),
    "20260731185401": (
        "6cefce3c6a1af6ae49e02e47d2ae156a",
        "e49b05ec67f68386896f6700108684f3eaa24ce2",
    ),
    "20260731192928": (
        "23af644914fe7d8529a47106ff1a1cdb",
        "ccc4ffba0157f04246c356631356e6532b2e5991",
    ),
    "20260731195927": (
        "2460b6b7ce5381d2dc778b9b89dfbc9d",
        "3c6c31d78272705cbd9ae11b3ebf898ce71edce0",
    ),
    "20260805194900": (
        "ed9f769f67de34a7c27d14e91e552a55",
        "1a14f25ed15b1ce6392099639e06c1a5160dc462",
    ),
    "20260805195000": (
        "440188573ff844089702c64ca5d536f7",
        "19e9c1d8562234e6a46f67b304004955a470d43e",
    ),
    "20260805201200": (
        "da75cb837f1c71b624c09d6421c7226f",
        "b163351fbc67ace4d936c64ac74b90525df4d1ba",
    ),
    "20260805231236": (
        "22ddc1aa95d3fc453e53f68a87b4a0a9",
        "b2c30784185f127cede2efe4f5ea519bdf4869b2",
    ),
    "20260805234500": (
        "46df49ff6847a129610bdb04fd63fd72",
        "a218e24192d874a64a0dfcf9348765bd82ab5752",
    ),
    "20260816091600": (
        "d2ed46a7566497158a9fe51b543aeec7",
        "149caa2e0714ce5baf477b4698321644b4d94a02",
    ),
    "20260816091700": (
        "51d208125fe45838375bbfb633a8df14",
        "50809b435e3883dcfd3c2858da16ed890d05a177",
    ),
    "20260816091727": (
        "1986b277310c37cb4427c9859ba76916",
        "78425d6c5c919e0a5bd2a81bc32dec958fa59bba",
    ),
    "20260816091905": (
        "bf6f32f72240f8fbe3d67b1516e8b9ba",
        "4807d08b124b27f987c0fa024a5376f53e189832",
    ),
    "20260819110102": (
        "ab8db840bfc39f693b9befc593578323",
        "ce3c56b7819e2cc007d813657be3c3e10fb00089",
    ),
    "20260820155755": (
        "c8b5c73482716082f48b1263529ab08a",
        "aa4ddf5a73fcc6d77f05d4fe135cd565341c9dd7",
    ),
    "20260821093947": (
        "036182e673147d21d13eb59f5d1a1483",
        "78c7e6956a6eb23c7f08015cfe7e149b4ed884f1",
    ),
    "20260821123119": (
        "62858fb0b19ad193383ae90265b610d1",
        "f9cf6c87b4c57727ba611f663d63d235c64411e4",
    ),
    "20260821123150": (
        "1aa15df19a3b9f6819c8757d1c8574ea",
        "45693bff38c5af2a0cc1380222b79bfd7028cf97",
    ),
}

REPLAY_ALIAS_RECEIPTS = {
    # Production-applied four-view retirement SQL is archived unchanged.
    # The replay-only alias also recognizes the exact pre-cut ACL state on
    # disposable Supabase previews; production applied bytes are NOT changed.
    # Fresh replay demands the same 4-view/10-trigger ACL and hash checks,
    # but checks the previous local migration by identity, not production
    # statements-array formatting.
    "20261017000912": (
        "0dcc197ff30adf74f88ed4d358f572dd",
        "83c9f0d8d688f123d3bb6b0ca4244d0b86afa99c",
    ),
    # Fresh Supabase replay lacks pg_cron. Production-applied SQL is preserved
    # byte-for-byte under verification/applied; replay skips only cron.schedule
    # when the capability is absent and never fabricates a refresh job.
    "20261008165231": (
        "3e581fb3463802ffa2296715b87bdadd",
        "671161c8174d5f82805e0ac7ba03791cdf346be0",
    ),
    # Empty-only final permission state; never replays the historical DELETE.
    "20261017021051": (
        "d8cc8bd7ec06d2c9884d451050528d48",
        "65715cbd21195a5103d20f47ae4b78c15e523d1d",
    ),
    "20260805210000": (
        "0b055159913ace8294a93fb659ddbd68",
        "2fa30df60f163da3c54dbe55e447bb553d2b7b04",
    ),
    "20260805210050": (
        "3679d2cb4a62e34315aebc2a4f19aa42",
        "8d7779fb58ce84fc9029e07134170e4551c48d63",
    ),
    "20260805210100": (
        "dfaf9729d4069f69641842dfcbddc874",
        "2616a8a5eedb5945162b2ea72723c636a9c56f0b",
    ),
    "20260805233000": (
        "f07903abc18d177c9f8ac8bd4722181e",
        "fbd63d99190e6a43c93db3743e8e764e0b516b8d",
    ),
    "20260806042000": (
        "a5e3bd37b09eefc748fb8ffd3b799fd8",
        "86362fff8bb7b14d282158ae399d78c5f12a8211",
    ),
}


def file_hashes(path: Path) -> set[str]:
    body = path.read_bytes()
    hashes = {hashlib.md5(body).hexdigest()}
    if body.endswith(b"\n"):
        hashes.add(hashlib.md5(body[:-1]).hexdigest())
    return hashes


def git_blob_sha1(path: Path) -> str:
    body = path.read_bytes()
    header = f"blob {len(body)}\0".encode()
    return hashlib.sha1(header + body).hexdigest()


# Executed production SQL stays immutable and independently hash-checked when
# automatic fresh replay uses a distinct, explicitly pinned empty-state variant.
VERBATIM_PRODUCTION_SQL_RECEIPTS = {
    # Exact SQL of the applied four-view retirement, untouched by local replay.
    "20261017000912": (
        "supabase/verification/applied/20261017000912_retire_genome_legacy_structural_view_access_20261016.sql",
        "0dcc197ff30adf74f88ed4d358f572dd",
        "1fc17005d93bd6ece8b50614da58a4fa82cd71cf",
    ),
    # Original SQL from Supabase production migration ledger (1 statement).
    "20261008165231": (
        "supabase/verification/applied/20261008165231_anomaly_viewfinder_materialized_v1.sql",
        "3e581fb3463802ffa2296715b87bdadd",
        "e42f2336952dd26928ddabc2ecaa34305613ffef",
    ),
    "20261017021051": (
        "supabase/verification/applied/20261017021051_purge_disqualified_genome_traits_20261017.sql",
        "d8cc8bd7ec06d2c9884d451050528d48",
        "96b7e647e00719e79899052d8bfaafe3482726b5",
    ),
}

def verify_verbatim_production_receipts(entries, production_by_version, replay_alias_receipts):
    violations = []
    for version, (archive_name, expected_md5, expected_blob) in entries.items():
        path = Path(archive_name)
        receipts = production_by_version.get(version, [])
        if len(receipts) != 1 or receipts[0].get("statements_md5") != expected_md5:
            violations.append((version, "production_receipt_mismatch"))
        if not path.is_file():
            violations.append((version, "archive_missing"))
        elif hashlib.md5(path.read_bytes()).hexdigest() != expected_md5 or git_blob_sha1(path) != expected_blob:
            violations.append((version, "archive_bytes_changed"))
        alias = replay_alias_receipts.get(version)
        canonical = Path("supabase/migrations") / path.name
        if alias is None or alias[0] != expected_md5 or not canonical.is_file():
            violations.append((version, "replay_alias_missing_or_mismatched"))
        elif git_blob_sha1(canonical) != alias[1]:
            violations.append((version, "replay_source_changed"))
    return violations


receipt_rows: list[dict[str, str]] = []
for receipt_path in PRODUCTION_RECEIPTS:
    with receipt_path.open(encoding="utf-8", newline="") as receipt_file:
        receipt_rows.extend(csv.DictReader(receipt_file, delimiter="\t"))

required_columns = {
    "version",
    "name",
    "statements_md5",
    "statement_count",
    "executable_md5",
}
malformed_receipts = [
    row
    for row in receipt_rows
    if set(row) != required_columns
    or len(row["version"]) != 14
    or not row["version"].isdigit()
    or not row["name"]
    or len(row["statements_md5"]) != 32
    or any(character not in "0123456789abcdef" for character in row["statements_md5"])
    or not row["statement_count"].isdigit()
    or int(row["statement_count"]) < 1
    or len(row["executable_md5"]) != 32
    or any(character not in "0123456789abcdef" for character in row["executable_md5"])
]

production_by_version: dict[str, list[dict[str, str]]] = defaultdict(list)
for row in receipt_rows:
    production_by_version[row["version"]].append(row)

production_duplicates = {
    version: rows
    for version, rows in production_by_version.items()
    if len(rows) > 1
}
production_versions = set(production_by_version)
production_hashes: dict[str, tuple[str, str]] = {}
for row in receipt_rows:
    production_hashes[row["statements_md5"]] = (row["version"], row["name"])
    production_hashes[row["executable_md5"]] = (row["version"], row["name"])

local_by_version: dict[str, list[Path]] = defaultdict(list)
# Preserve the historic receipt/byte contract across active and held files.
# Recovered identities are separately verified by the live-inventory audit.
with Path("supabase/verification/production_live_migration_inventory_20261128.tsv").open(encoding="utf-8", newline="") as inventory_file:
    baseline_rows = list(csv.DictReader(inventory_file, delimiter="\t"))
    recovered_versions = {r["version"] for r in baseline_rows if r["prior_classification"] == "recovered_identity"}
with Path("supabase/verification/production_unrecorded_repository_migrations_20261128.tsv").open(encoding="utf-8", newline="") as held_file:
    held_versions = {r["version"] for r in csv.DictReader(held_file, delimiter="\t")}
forward = read_forward(Path.cwd(), {r["version"] for r in baseline_rows}, held_versions)
if set(forward) & (set(APPROVED_REPOSITORY_ONLY) | production_versions):
    raise SystemExit("forward identity collides with historical receipt")
# Preserve the historical audit and additionally verify pinned future files.
APPROVED_REPOSITORY_ONLY.update(forward)
if len(recovered_versions) != 5:
    raise SystemExit("recovered production identity inventory incomplete")
historical_paths = [p for p in Path("supabase/migrations").glob("*.sql") if p.name.split("_", 1)[0] not in recovered_versions]
historical_paths += list(Path("supabase/verification/held_migrations").glob("*.sql"))
for path in sorted(historical_paths):
    version = path.name.split("_", 1)[0]
    if len(version) == 14 and version.isdigit():
        local_by_version[version].append(path)

local_versions = set(local_by_version)
approved_repository_only_versions = set(APPROVED_REPOSITORY_ONLY)
missing_production = sorted(production_versions - local_versions)
missing_repository_only = sorted(approved_repository_only_versions - local_versions)
unexpected_local = sorted(
    local_versions - production_versions - approved_repository_only_versions
)
duplicates = {
    version: paths
    for version, paths in local_by_version.items()
    if len(paths) > 1
}

name_mismatches: list[tuple[str, str, str]] = []
hash_mismatches: list[tuple[str, str, str, str]] = []
for version in sorted(production_versions & local_versions):
    if version in duplicates:
        continue
    receipt = production_by_version[version][0]
    path = local_by_version[version][0]
    expected_name = f"{version}_{receipt['name']}.sql"
    if path.name != expected_name:
        name_mismatches.append((version, path.name, expected_name))
    actual_md5 = hashlib.md5(path.read_bytes()).hexdigest()
    source_controlled_application = SOURCE_CONTROLLED_APPLICATION_RECEIPTS.get(
        version
    )
    source_controlled_match = (
        source_controlled_application is not None
        and receipt["statements_md5"] == source_controlled_application[0]
        and git_blob_sha1(path) == source_controlled_application[1]
    )
    replay_alias = REPLAY_ALIAS_RECEIPTS.get(version)
    replay_alias_match = (
        replay_alias is not None
        and receipt["statements_md5"] == replay_alias[0]
        and git_blob_sha1(path) == replay_alias[1]
    )
    if (
        actual_md5 != receipt["executable_md5"]
        and not source_controlled_match
        and not replay_alias_match
    ):
        hash_mismatches.append(
            (version, path.name, receipt["executable_md5"], actual_md5)
        )

repository_only_name_mismatches: list[tuple[str, str, str]] = []
repository_only_hash_mismatches: list[tuple[str, str, str, str]] = []
for version in sorted(approved_repository_only_versions & local_versions):
    if version in duplicates:
        continue
    path = local_by_version[version][0]
    expected_name, expected_blob_sha1 = APPROVED_REPOSITORY_ONLY[version]
    if path.name != expected_name:
        repository_only_name_mismatches.append(
            (version, path.name, expected_name)
        )
    actual_blob_sha1 = git_blob_sha1(path)
    if actual_blob_sha1 != expected_blob_sha1:
        repository_only_hash_mismatches.append(
            (version, path.name, expected_blob_sha1, actual_blob_sha1)
        )

repository_only_production_hash_duplicates: list[
    tuple[str, str, str, str, str]
] = []
for version in sorted(approved_repository_only_versions & local_versions):
    for path in local_by_version[version]:
        for statements_md5 in file_hashes(path):
            if statements_md5 in production_hashes:
                production_version, production_name = production_hashes[statements_md5]
                repository_only_production_hash_duplicates.append(
                    (
                        version,
                        path.name,
                        production_version,
                        production_name,
                        statements_md5,
                    )
                )
                break

verbatim_production_mismatches = verify_verbatim_production_receipts(
    VERBATIM_PRODUCTION_SQL_RECEIPTS, production_by_version, REPLAY_ALIAS_RECEIPTS
)

print(f"PRODUCTION_RECEIPT_COUNT={len(receipt_rows)}")
print(f"PRODUCTION_VERSION_COUNT={len(production_versions)}")
print(f"LOCAL_14_DIGIT_COUNT={len(local_versions)}")
print(f"APPROVED_REPOSITORY_ONLY_COUNT={len(APPROVED_REPOSITORY_ONLY)}")
print(f"MISSING_PRODUCTION_COUNT={len(missing_production)}")
for version in missing_production:
    print(f"MISSING_PRODUCTION_VERSION={version}")
print(f"MISSING_REPOSITORY_ONLY_COUNT={len(missing_repository_only)}")
for version in missing_repository_only:
    print(f"MISSING_REPOSITORY_ONLY_VERSION={version}")
print(f"UNEXPECTED_LOCAL_COUNT={len(unexpected_local)}")
for version in unexpected_local:
    names = "|".join(path.name for path in local_by_version[version])
    print(f"UNEXPECTED_LOCAL_VERSION={version}|{names}")
print(f"DUPLICATE_LOCAL_VERSION_COUNT={len(duplicates)}")
for version, paths in sorted(duplicates.items()):
    names = "|".join(path.name for path in paths)
    print(f"DUPLICATE_LOCAL_VERSION={version}|{names}")
print(f"DUPLICATE_PRODUCTION_VERSION_COUNT={len(production_duplicates)}")
for version in sorted(production_duplicates):
    print(f"DUPLICATE_PRODUCTION_VERSION={version}")
print(f"MALFORMED_PRODUCTION_RECEIPT_COUNT={len(malformed_receipts)}")
print(f"PRODUCTION_NAME_MISMATCH_COUNT={len(name_mismatches)}")
for version, actual, expected in name_mismatches:
    print(f"PRODUCTION_NAME_MISMATCH={version}|{actual}|{expected}")
print(f"PRODUCTION_HASH_MISMATCH_COUNT={len(hash_mismatches)}")
for version, name, expected, actual in hash_mismatches:
    print(f"PRODUCTION_HASH_MISMATCH={version}|{name}|{expected}|{actual}")
print(
    "REPOSITORY_ONLY_NAME_MISMATCH_COUNT="
    f"{len(repository_only_name_mismatches)}"
)
for version, actual, expected in repository_only_name_mismatches:
    print(f"REPOSITORY_ONLY_NAME_MISMATCH={version}|{actual}|{expected}")
print(
    "REPOSITORY_ONLY_HASH_MISMATCH_COUNT="
    f"{len(repository_only_hash_mismatches)}"
)
for version, name, expected, actual in repository_only_hash_mismatches:
    print(f"REPOSITORY_ONLY_HASH_MISMATCH={version}|{name}|{expected}|{actual}")
print(
    "SOURCE_CONTROLLED_APPLICATION_RECEIPT_COUNT="
    f"{len(SOURCE_CONTROLLED_APPLICATION_RECEIPTS)}"
)
print(f"REPLAY_ALIAS_RECEIPT_COUNT={len(REPLAY_ALIAS_RECEIPTS)}")
print(
    "REPOSITORY_ONLY_PRODUCTION_HASH_DUPLICATE_COUNT="
    f"{len(repository_only_production_hash_duplicates)}"
)
for (
    version,
    name,
    production_version,
    production_name,
    statements_md5,
) in repository_only_production_hash_duplicates:
    print(
        "REPOSITORY_ONLY_PRODUCTION_HASH_DUPLICATE="
        f"{version}|{name}|{production_version}|{production_name}|{statements_md5}"
    )

print(f"VERBATIM_PRODUCTION_SQL_RECEIPT_COUNT={len(VERBATIM_PRODUCTION_SQL_RECEIPTS)}")
print(f"VERBATIM_PRODUCTION_SQL_MISMATCH_COUNT={len(verbatim_production_mismatches)}")
for version, reason in verbatim_production_mismatches:
    print(f"VERBATIM_PRODUCTION_SQL_MISMATCH={version}|{reason}")

if (
    verbatim_production_mismatches
    or missing_production
    or missing_repository_only
    or unexpected_local
    or duplicates
    or production_duplicates
    or malformed_receipts
    or name_mismatches
    or hash_mismatches
    or repository_only_name_mismatches
    or repository_only_hash_mismatches
    or repository_only_production_hash_duplicates
):
    raise SystemExit(1)

print("MIGRATION_LEDGER_PARITY_CONTRACT=PASS")
