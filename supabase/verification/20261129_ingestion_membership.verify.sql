-- Isolated PostgreSQL replay only. Uses temporary tables, never production rows.
DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE i.indrelid='public.civic_genome_bill_version'::regclass
      AND c.relname='idx_genome_ingestion_registered_membership'
      AND i.indisready AND i.indisvalid
      AND pg_get_indexdef(i.indexrelid)='CREATE INDEX idx_genome_ingestion_registered_membership ON public.civic_genome_bill_version USING btree (bill_version_id) WHERE (processing_state = ''registered''::text)'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE i.indrelid='public.civic_genome_legislative_version_queue'::regclass
      AND c.relname='idx_genome_ingestion_eligible_lease'
      AND i.indisready AND i.indisvalid
      AND pg_get_indexdef(i.indexrelid)='CREATE INDEX idx_genome_ingestion_eligible_lease ON public.civic_genome_legislative_version_queue USING btree (locked_at, queue_id) WHERE ((queue_state = ''eligible''::text) AND (locked_at IS NOT NULL))'
  ) THEN RAISE EXCEPTION 'ingestion index missing or drifted'; END IF;
END
$verify$;
SET work_mem='7MB';
SET random_page_cost=1.1;
SET jit=off;
CREATE TEMP TABLE ingestion_fixture_version (bill_version_id bigint PRIMARY KEY, processing_state text NOT NULL, payload text NOT NULL);
CREATE TEMP TABLE ingestion_fixture_queue (queue_id bigint PRIMARY KEY, bill_version_id bigint NOT NULL UNIQUE, queue_state text NOT NULL, next_attempt_at timestamptz NOT NULL, locked_at timestamptz, created_at timestamptz NOT NULL);
-- 75k older completed entries, with future, held, fresh lease, stale lease, and ties.
INSERT INTO ingestion_fixture_version
SELECT n, CASE WHEN n<=75000 THEN 'source_ingested' ELSE 'registered' END, repeat(md5(n::text),32)
FROM generate_series(1,250000) n;
INSERT INTO ingestion_fixture_queue
SELECT n,n,CASE WHEN n=75001 THEN 'held' ELSE 'eligible' END,
  CASE WHEN n=75002 THEN now()+interval '1 day' ELSE now()-interval '1 day' END,
  CASE WHEN n=75003 THEN now()-interval '5 minutes' WHEN n=75004 THEN now()-interval '61 minutes' ELSE NULL END,
  '2026-01-01'::timestamptz + ((n-1)/2)*interval '1 second'
FROM generate_series(1,110000) n;
CREATE INDEX ingestion_fixture_old_claim ON ingestion_fixture_queue(queue_state,next_attempt_at,created_at);
ANALYZE ingestion_fixture_queue;
ANALYZE ingestion_fixture_version;
DO $baseline$
DECLARE plan json; ids bigint[];
BEGIN
  SELECT array_agg(queue_id ORDER BY queue_id) INTO ids FROM (
    select queue.queue_id
      from ingestion_fixture_queue queue
      join ingestion_fixture_version version
        on version.bill_version_id = queue.bill_version_id
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => 60)
       )
       and version.processing_state = 'registered'
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit 5
  ) original;
  IF ids IS DISTINCT FROM ARRAY[75004,75005,75006,75007,75008]::bigint[] THEN RAISE EXCEPTION 'original fixture claim: %',ids; END IF;
  EXECUTE $plan$EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    select queue.queue_id
      from ingestion_fixture_queue queue
      join ingestion_fixture_version version
        on version.bill_version_id = queue.bill_version_id
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => 60)
       )
       and version.processing_state = 'registered'
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit 5
$plan$ INTO plan;
  RAISE NOTICE 'original fixture plan: %',plan;
END
$baseline$;
CREATE INDEX ingestion_fixture_registered ON ingestion_fixture_version(bill_version_id) WHERE processing_state='registered';
CREATE INDEX ingestion_fixture_stale ON ingestion_fixture_queue(locked_at,queue_id) WHERE queue_state='eligible' AND locked_at IS NOT NULL;
VACUUM ANALYZE ingestion_fixture_version;
VACUUM ANALYZE ingestion_fixture_queue;
DO $compare$
DECLARE plan json; ids bigint[]; empty_ids bigint[];
BEGIN
  SELECT array_agg(queue_id ORDER BY queue_id) INTO ids FROM (
    select queue.queue_id
      from ingestion_fixture_queue queue
      join (
        select version.bill_version_id
        from ingestion_fixture_version version
        where version.processing_state = 'registered'
        offset 0
      ) version on version.bill_version_id = queue.bill_version_id
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => 60)
       )
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit 5
  ) candidate;
  IF ids IS DISTINCT FROM ARRAY[75004,75005,75006,75007,75008]::bigint[] THEN RAISE EXCEPTION 'candidate fixture claim: %',ids; END IF;
  EXECUTE $plan$EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    select queue.queue_id
      from ingestion_fixture_queue queue
      join (
        select version.bill_version_id
        from ingestion_fixture_version version
        where version.processing_state = 'registered'
        offset 0
      ) version on version.bill_version_id = queue.bill_version_id
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => 60)
       )
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit 5
$plan$ INTO plan;
  RAISE NOTICE 'candidate fixture plan: %',plan;
  IF position('ingestion_fixture_registered' in plan::text)=0 THEN RAISE EXCEPTION 'candidate did not use registered index'; END IF;
  -- All due registered rows removed from eligibility: no false candidate.
  UPDATE ingestion_fixture_queue SET queue_state='held' WHERE bill_version_id>75000;
  SELECT array_agg(queue_id) INTO empty_ids FROM (
    select queue.queue_id
      from ingestion_fixture_queue queue
      join (
        select version.bill_version_id
        from ingestion_fixture_version version
        where version.processing_state = 'registered'
        offset 0
      ) version on version.bill_version_id = queue.bill_version_id
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => 60)
       )
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit 5
  ) candidate;
  IF empty_ids IS NOT NULL THEN RAISE EXCEPTION 'empty claim was not empty: %',empty_ids; END IF;
END
$compare$;
