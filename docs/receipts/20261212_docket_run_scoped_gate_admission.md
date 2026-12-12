# Docket run-scoped gate admission: proposal receipt (2026-12-12)

Asked for by the Rosetta lane for the 100-bill end-to-end run (Alexander's go, 2026-12-12 14:54 UTC): open the gate to exactly the run's bills, each pinned to the print the draw took, and leave every other bill alone. This builds on top of `20261212175253_docket_shared_text_leaf_layer`.

## Design
- `docket_run_scoped_admission` has one row per (run, bill), holding the pinned `source_document_key` and the list's sha256. A row does nothing until it is sealed and opened, and `closed_at` shuts it again. Nothing is deleted to close a run.
- The gate keeps its cache path unchanged. A run path joins open admission rows to `docket_bill_observed_text_leaf` on bill **and** pinned key, so a bill whose current print has moved is not admitted. Both paths feed the same final select, and the authority hash is computed in one place. If the cache path ever names a run bill, the cache row wins, so a bill never gets two authority rows. That matters because `load_docket_operational_authority` requires exactly one.
- Run rows use the admission's id as `activation_id`. They use the Docket detail fetch as `cache_fetched_at`, because there is no cache window for a run. That keeps the pipeline's `detail >= cache` check true.
- `docket_run_scoped_admission_drift` lists every open row whose pinned print is no longer the bill's current leaf, or that has no leaf at all.

## Evidence
- PGlite test `server/docket-run-scoped-gate-admission.test.ts`, 8 tests passing:
  - with no admission rows, the gate returns the same rows and columns as before;
  - no duplicate row when the cache path already names a run bill;
  - loaded rows and sealed rows do nothing, and opened rows admit only bills whose pin is still current;
  - run rows pass the pipeline's own checks;
  - drift reports both a moved print and a missing leaf;
  - a row can't be opened unless it was sealed, and closing removes it from the gate;
  - a run can be stopped before it opens, and two runs cannot both open one bill;
  - the rollback restores the shared-layer gate exactly.
- Live read-only check on 2026-12-12 against the draw list (sha256 `c8cbfb21…51d72`): all 100 pinned keys are the bill's current leaf in `docket_bill_observed_text_leaf`. Every one of the 100 bills has exactly one leaf, and none is in the gate today.

## Note for the run
The enqueue trigger fires on inserts and updates to `civic_genome_bill_version`. Opening the gate does not enqueue anything by itself. Versions that already exist reach the version queue only through whatever the run uses to enqueue them, or when the version row is next written.

## Apply and undo
Applying is covered by Alexander's go on the run, and happens once the Rosetta lane says the draw is checked and sealed. The steps are in `supabase/proposals/20261212_docket_run_scoped_gate_admission_rosetta_100.steps.sql`. Undo with `supabase/proposals/20261212_docket_run_scoped_gate_admission.rollback.sql`. To stop the run without undoing anything, set `closed_at`.
