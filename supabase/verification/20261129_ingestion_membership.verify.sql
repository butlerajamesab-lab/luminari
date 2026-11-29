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

-- Benchmark both original and narrow SQL after identical index installation and
-- maintenance. Alternate their order to limit cache-order confounding. No
-- wall-clock threshold in CI; inspect timing and buffer evidence before merge.
CREATE TEMP TABLE ingestion_fixture_benchmark (
  phase text NOT NULL, variant text NOT NULL, trial integer NOT NULL,
  execution_ms numeric NOT NULL, local_read_blocks bigint NOT NULL,
  local_hit_blocks bigint NOT NULL, temp_written_blocks bigint NOT NULL,
  uses_membership_index boolean NOT NULL
);
CREATE FUNCTION pg_temp.ingestion_fixture_benchmark_run(phase_name text, include_ordered boolean)
RETURNS void LANGUAGE plpgsql AS $bench$
DECLARE
  variants text[] := ARRAY['original','narrow','ordered_lateral'];
  statements text[] := ARRAY[$old$    select queue.queue_id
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
     limit 5$old$,$narrow$    select queue.queue_id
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
     limit 5$narrow$,$ordered$    select queue.queue_id
      from ingestion_fixture_queue queue
      join lateral (
        select version.bill_version_id
        from ingestion_fixture_version version
        where version.processing_state = 'registered'
          and version.bill_version_id = queue.bill_version_id
        offset 0
      ) version on true
     where queue.queue_state = 'eligible'
       and queue.next_attempt_at <= now()
       and (
         queue.locked_at is null
         or queue.locked_at < now() - make_interval(mins => 60)
       )
     order by queue.created_at, queue.queue_id
     for update of queue skip locked
     limit 5$ordered$];
  ord integer[];
  i integer;
  trial integer;
  plan json;
  ids bigint[];
BEGIN
  FOR trial IN 0..3 LOOP
    ord := CASE WHEN include_ordered THEN
      CASE WHEN trial % 2=0 THEN ARRAY[1,2,3] ELSE ARRAY[3,2,1] END
      ELSE CASE WHEN trial % 2=0 THEN ARRAY[1,2] ELSE ARRAY[2,1] END END;
    FOREACH i IN ARRAY ord LOOP
      EXECUTE 'SELECT array_agg(queue_id ORDER BY queue_id) FROM ('||statements[i]||') AS claim' INTO ids;
      IF ids IS DISTINCT FROM ARRAY[75004,75005,75006,75007,75008]::bigint[] THEN
        RAISE EXCEPTION 'benchmark selection mismatch: % % %',phase_name,variants[i],ids;
      END IF;
      EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '||statements[i] INTO plan;
      IF trial > 0 THEN
        INSERT INTO ingestion_fixture_benchmark VALUES (
          phase_name,variants[i],trial,(plan->0->>'Execution Time')::numeric,
          (plan->0->'Plan'->>'Local Read Blocks')::bigint,
          (plan->0->'Plan'->>'Local Hit Blocks')::bigint,
          (plan->0->'Plan'->>'Temp Written Blocks')::bigint,
          position('ingestion_fixture_registered' in plan::text)>0
        );
      END IF;
      IF trial=1 THEN RAISE NOTICE 'matched benchmark plan % %: %',phase_name,variants[i],plan; END IF;
    END LOOP;
  END LOOP;
END
$bench$;
-- Restore only the synthetic registered queue rows changed by the empty-case test.
UPDATE ingestion_fixture_queue SET queue_state='eligible' WHERE bill_version_id>75001;
VACUUM ANALYZE ingestion_fixture_queue;
-- Compare the original SQL with and without the two proposed indexes under
-- identical fixture data, maintenance and warm-up rules. Repeat the indexed
-- phase before and after the no-index phase to expose ordering effects.
VACUUM ANALYZE ingestion_fixture_version;
SELECT pg_temp.ingestion_fixture_benchmark_run('index_only_before',false);
DROP INDEX ingestion_fixture_registered;
DROP INDEX ingestion_fixture_stale;
VACUUM ANALYZE ingestion_fixture_version;
VACUUM ANALYZE ingestion_fixture_queue;
SELECT pg_temp.ingestion_fixture_benchmark_run('baseline_no_membership',false);
CREATE INDEX ingestion_fixture_registered ON ingestion_fixture_version(bill_version_id) WHERE processing_state='registered';
CREATE INDEX ingestion_fixture_stale ON ingestion_fixture_queue(locked_at,queue_id) WHERE queue_state='eligible' AND locked_at IS NOT NULL;
VACUUM ANALYZE ingestion_fixture_version;
VACUUM ANALYZE ingestion_fixture_queue;
SELECT pg_temp.ingestion_fixture_benchmark_run('same_indexes',false);
-- Experimental order index, fixture only. No third production migration.
CREATE INDEX ingestion_fixture_ordered ON ingestion_fixture_queue(created_at,queue_id)
INCLUDE(bill_version_id,next_attempt_at,locked_at) WHERE queue_state='eligible';
VACUUM ANALYZE ingestion_fixture_queue;
SELECT pg_temp.ingestion_fixture_benchmark_run('ordered_index',true);
SELECT phase,variant,count(*) trials,
       round(percentile_cont(0.5) within group(order by execution_ms)::numeric,3) median_ms,
       min(local_read_blocks) min_read_blocks,max(local_read_blocks) max_read_blocks,
       round(avg(local_hit_blocks),1) mean_hit_blocks,
       max(temp_written_blocks) max_temp_written_blocks,
       bool_and(uses_membership_index) membership_index_every_trial
FROM ingestion_fixture_benchmark GROUP BY phase,variant ORDER BY phase,variant;

-- Stale lease recovery must clear only eligible leases whose versions already
-- left registered. Include a held lease, an unexpired lease, and a registered lease.
UPDATE ingestion_fixture_queue SET locked_at=CASE
  WHEN queue_id=2 THEN now()-interval '5 minutes'
  ELSE now()-interval '61 minutes' END
WHERE queue_id IN (1,2,3,75004);
UPDATE ingestion_fixture_queue SET queue_state='held' WHERE queue_id=3;
DO $lease$
DECLARE cleared bigint[];
BEGIN
  WITH recovered AS (
    UPDATE ingestion_fixture_queue queue SET locked_at=NULL
    FROM ingestion_fixture_version version
    WHERE version.bill_version_id=queue.bill_version_id
      AND queue.queue_state='eligible'
      AND queue.locked_at IS NOT NULL
      AND queue.locked_at<now()-make_interval(mins=>60)
      AND version.processing_state<>'registered'
    RETURNING queue.queue_id
  ) SELECT array_agg(queue_id ORDER BY queue_id) INTO cleared FROM recovered;
  IF cleared IS DISTINCT FROM ARRAY[1]::bigint[]
    OR EXISTS(SELECT 1 FROM ingestion_fixture_queue WHERE queue_id IN (2,3,75004) AND locked_at IS NULL)
  THEN RAISE EXCEPTION 'stranded lease recovery mismatch: %',cleared; END IF;
END
$lease$;
