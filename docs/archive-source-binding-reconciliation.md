# Archive-only source binding reconciliation — preparation lane

## Purpose
Recover exact source-content identities from already stored Docket, Civic Genome and Rosetta records. No paid-provider access, acquisition, engine invocation, execution authorization, queue writes, or receipt mutation. The installed bill-version quarantine intentionally blocks introducing/changing rosetta_* receipt fields; do not bypass it. The ingestion driver retains document ID, content and byte hash, source version and URL rather than those fields.

## Usage
Provide read-only Postgres credentials in LIGHTHOUSE_SOURCE_AUDIT_DATABASE_URL and ROSETTA_SOURCE_AUDIT_DATABASE_URL, then:
```sh
node scripts/archive-source-binding-reconciliation.mjs --limit 200 > page-001.json
```
Resume using the returned next_cursor:
```sh
node scripts/archive-source-binding-reconciliation.mjs --after <uuid> --limit 200 > page-002.json
```
One invocation, at most 200 ordered version rows, two read-only transactions, 10s statement timeout, no automatic loop or retry. Limit two exact Rosetta matches per input so missing/ambiguous records hold. Existing source-content UUID and identity hash must agree when present. Recorded official and provider-copy URL are different provenance fields. A provider-copy observation needs the exact recorded official/provider locators, provider document ID, hash, size, extraction byte SHA, and historical hash/size validation flags. These flags are historical assertions, not an independent new authentication of official bytes. Never overwrite a URL or infer a missing field to make a match.

Output has one disposition per selected version, lineage references, observed UUID, source/byte hashes, both locators, a deterministic page item digest, and cursor. All observations have admission_authorized=false. Do not interpret exact metadata match as canonical output, current operative law, or execution readiness. Does not inspect actual source bytes or source_text; a separate evidence gate must do that. The independent repeatable-read transactions do not constitute a distributed immutable snapshot; freeze a campaign manifest and recheck exact source inputs before any later approved writes. This is not the 375,239-row registry census, only the source_ingested subset.

## Retrieved production evidence (December 1–2 checkpoint)
100,715 source_ingested versions all have valid recorded content and byte SHA-256, source URL and source version; 93,049 omit both content UUID and identity hash. Current production trigger body blocks introduction/modification of rosetta_ receipt keys. Existing predecessor/base relations and all publication fences remain unchanged.

A four-cohort sample (50 each text/amendment with/without content UUID, ordered by bill_version_id) found 199 unique source-key/document-ID/content-hash/byte-hash matches; 181 also agree on version and URL and existing UUID/identity; 18 differ only in official versus provider locator; one amendment has no source-content row by recorded ID or Docket key. WA amendment key amendment:2068763:275208, doc 4496, Genome version 02196979-47c4-44c2-8250-179002b1b53a; existing attachment evaluation reports preserved_source_content_not_found. Hold; check preserved storage/archives before considering acquisition.

Executed the candidate's actual PAGE_SQL and MATCH_SQL through read-only DB connectors and evaluated the retrieved candidate classifier on first ordered page of 200. First pass held nine receipts naming provider URL rather than official locator. Corrected only that distinction, requiring full recorded provider-copy proof. Final page: 183 exact_metadata_match, 17 recorded_verified_provider_copy, zero held, 186 missing UUIDs uniquely resolved. Cursor 00775a3e-39c4-4819-8280-6a12c1dc62c9. This page and the stratified sample overlap; do not add denominators. Credentialed CLI not executed. Regression tests added to existing Vitest suite; CI pending. No production mutation or LegiScan calls.

## Next
Run bounded pages under verified capacity, preserve all outcomes, reconcile source rows absent from Genome and registered/failed versions separately. Never force held amendments into the corpus or run a stale receipt. Preserve previous tested version matching rules; the missing content UUID is not a reason to refetch a source. Publication remains blocked until the separately reviewed engine-neutral source-bound certification/assembly/Prism return path is proven.
