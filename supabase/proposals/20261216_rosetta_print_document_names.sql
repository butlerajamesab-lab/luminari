-- Rosetta database (kjzytnzkkdpdxtqtjlew), not Lighthouse.
-- Renames each Docket print in public.source_document from
--   "<bill>: <type> — <bill title>"
-- to the per-print name the pipeline now gives new prints
-- (server/rosetta-print-document-name.ts):
--   "<bill>: print <sequence>, <type>[, <date>] — bill title on file: <bill title>"
-- Sequence, type and date come from the print's newest stored content row
-- (the Docket metadata registered with it). LegiScan's no-date values
-- (0000-00-00, 1969-12-31) are left out. A row is renamed only when its
-- current name rebuilds exactly from bill, type and title, so nothing is
-- guessed. Prints with no stored content keep their name (no metadata here).
-- Every rename is recorded with the previous name; the rollback restores it.
create table if not exists rosetta_private.source_document_name_correction (
  source_document_id integer not null references public.source_document(id),
  previous_name text not null,
  corrected_name text not null,
  correction_reason text not null,
  corrected_at timestamptz not null default now(),
  primary key (source_document_id, correction_reason)
);

with print as (
  select document.id,
         document.document_name,
         split_part(document.document_name, ': ', 1) as bill,
         substr(document.document_name,
                position(' — ' in document.document_name) + 3) as title,
         latest.meta
    from public.source_document document
    cross join lateral (
      select content.source_metadata as meta
        from public.source_document_content content
       where content.source_document_id = document.id
       order by content.created_at desc
       limit 1
    ) latest
   where document.document_identifier like 'docket:%'
), parts as (
  select id, document_name, bill, title,
         coalesce(meta ->> 'docket_provider_sequence',
                  meta -> 'registered_metadata' ->> 'provider_sequence') as sequence,
         coalesce(meta ->> 'docket_provider_document_type',
                  meta -> 'registered_metadata' ->> 'provider_document_type') as type,
         nullif(nullif(left(coalesce(meta ->> 'docket_provider_date',
                  meta -> 'registered_metadata' ->> 'provider_date'), 10),
                  '0000-00-00'), '1969-12-31') as print_date
    from print
), named as (
  select id, document_name,
         bill || ': ' || concat_ws(', ', 'print ' || sequence, type,
                                   case when print_date ~ '^\d{4}-\d{2}-\d{2}$' then print_date end)
              || ' — bill title on file: ' || title as corrected_name
    from parts
   where sequence ~ '^[1-9][0-9]*$'
     and document_name = bill || ': ' || type || ' — ' || title
), recorded as (
  insert into rosetta_private.source_document_name_correction
    (source_document_id, previous_name, corrected_name, correction_reason)
  select id, document_name, corrected_name, 'per_print_name_2026_12_16'
    from named
  on conflict do nothing
  returning source_document_id, corrected_name
)
update public.source_document document
   set document_name = recorded.corrected_name
  from recorded
 where document.id = recorded.source_document_id;
