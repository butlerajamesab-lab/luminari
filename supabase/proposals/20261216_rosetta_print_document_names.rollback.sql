-- Rosetta database. Puts back every name changed by
-- 20261216_rosetta_print_document_names.sql, from its record. The record
-- rows stay (they are the history of the change).
update public.source_document document
   set document_name = correction.previous_name
  from rosetta_private.source_document_name_correction correction
 where correction.source_document_id = document.id
   and correction.correction_reason = 'per_print_name_2026_12_16'
   and document.document_name = correction.corrected_name;
