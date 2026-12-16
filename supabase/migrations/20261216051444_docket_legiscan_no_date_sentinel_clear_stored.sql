-- Companion to 20261216_docket_legiscan_no_date_sentinel.proposal.sql.
-- Clears LegiScan's 1969-12-31 "no date" from stored prints. Safe to run
-- again: it touches only rows whose stored date is 1969-12-31 and whose raw
-- LegiScan payload says 1969-12-31 (kept in latest_metadata.provider_payload,
-- which is also the undo). Prints pinned by an open run-scoped admission are
-- left until that run closes, so a run in progress keeps the inputs it
-- started with; run this again after closing the run to clear them.
update public.docket_bill_source_document document
   set provider_date = null
 where document.provider_date = date '1969-12-31'
   and document.latest_metadata -> 'provider_payload' ->> 'date' = '1969-12-31'
   and not exists (
     select 1
       from public.docket_run_scoped_admission admission
      where admission.source_document_key = document.source_document_key
        and admission.opened_at is not null
        and admission.closed_at is null
   );
