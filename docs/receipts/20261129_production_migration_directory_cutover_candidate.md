# Production migration directory cutover candidate

This branch is stacked on PR #922 head ed87657a7d7d4ed5967207703ac5b06d0d890ed5. Its initial cutover commit 6670a0d06d30151da973fe671b99b9cb08755bbe was prepared only after a read-only comparison of all 647 live version/name pairs with the captured inventory. The pairs matched exactly.

- Active directory: 647 recorded identities; five recovered files restored from exact production SQL archives. Those archives are retained.
- Held directory: supabase/verification/held_migrations, 21 original files with their original Git blobs. Four alternate IDs and 17 unrecorded IDs must not be automatically applied.
- Original receipt audit remains a historical 663-file byte check across active and held files. The separate active-identity audit checks the actual directory against the live inventory and exact recovered archives.
- Disposable behavior replay deliberately stages 15 observed-but-unrecorded dependencies alongside the 647 active identities (662 total). The candidate CTE is tested in a disposable database, not installed in production. The independent 647 replay is retained.
- The two absent dependencies remain held. No permission, guard, data, or schema changes are part of this directory-only cutover.

This is not a completed production reconciliation. The production ledger lacks 15 observed dependency identities; object presence is not a historical execution receipt. Do not mark them applied merely to remove a warning, and do not rerun their historical data changes. Catalog differences and provenance remain separate follow-up gates. Active-only replay does not reproduce all production behavior.

Before merging: complete exact-head CI, retain all old verification gates, inspect catalog difference report, recheck production identity set immediately before deployment, establish main integration's migration behavior, and verify no migration is pending for the cutover. Do not merge with any failed required test or unresolved review finding. After controlled merge, verify actual main Supabase workflow status and unchanged production ledger, queue protections and worker health. If any additional live identity appears, stop and reconcile instead of applying unreviewed SQL.

Rollback of the candidate is a branch-only Git revert; no database rollback is necessary unless an independent production change occurs. Do not restore the old active directory onto main without reviewing the consequences of its known deployment mismatch.
