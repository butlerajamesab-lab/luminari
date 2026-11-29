-- Disposable replay only; confirm exact index structure and validity, not production installation.
DO $$
DECLARE actual text;
BEGIN
 SELECT pg_get_indexdef(c.oid) INTO actual FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_index i ON i.indexrelid=c.oid
 WHERE n.nspname='public' AND c.relname='idx_genome_version_amendment_attachment_candidates' AND i.indisvalid AND i.indisready AND i.indrelid='public.civic_genome_bill_version'::regclass;
 IF actual IS DISTINCT FROM 'CREATE INDEX idx_genome_version_amendment_attachment_candidates ON public.civic_genome_bill_version USING btree (updated_at, bill_version_id) WHERE ((document_family = ''amendment''::text) AND (processing_state = ''source_ingested''::text) AND (rosetta_source_document_id IS NOT NULL) AND (((NOT (receipt_json ? ''amendment_attachment_evaluation_v1''::text)) AND ((base_bill_version_id IS NULL) OR (NOT (receipt_json ? ''amendment_attachment_v1''::text)))) OR (((receipt_json -> ''amendment_attachment_evaluation_v1''::text) ->> ''status''::text) = ANY (ARRAY[''evaluating''::text, ''evaluation_failed''::text]))))' THEN
 RAISE EXCEPTION 'forward index missing, invalid or wrong definition: %',actual;
 END IF;
END $$;
