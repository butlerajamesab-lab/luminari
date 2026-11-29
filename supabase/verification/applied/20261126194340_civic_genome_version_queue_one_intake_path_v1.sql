-- =============================================================================
-- 20261126120000_civic_genome_version_queue_one_intake_path_v1.sql
-- DRAFT. NOT APPLIED ANYWHERE EXCEPT A THROWAWAY LOCAL POSTGRES.
-- Needs Alexander's approval before it goes near Lighthouse (wepxlinwbjrkqdzkqpar).
--
-- Harvest Ledger guard 1 (one intake path): queue admission and lineage rules
-- may depend on bill STATE, never on intake SOURCE (API vs bulk archive).
-- Harvest Ledger guard 11 (provider budget): concluded bills never spend
-- LegiScan calls.
--
-- What this does, in order:
--   A. Preflight: refuse to run unless the live enqueue trigger function is
--      byte-for-byte the one observed on 2026-11-26 (md5 4315a2fc...).
--   B. docket_bill_deliberation_class_v1(bill_id): 'current' | 'deliberated' |
--      'unverified', the SQL twin of server/docket-live-update-eligibility.ts
--      (#851/#863). Reads the cached bill JSON only. Never reads the cache's
--      `source` column, so a bulk bill and an API bill in the same state get
--      the same answer.
--   C. Replace enqueue_docket_current_authoritative_version_v1 with the same
--      body minus the #763 bulk-archive branch. Nothing else changes.
--   D. A BEFORE INSERT/UPDATE policy trigger on the version queue: any row that
--      would become 'eligible' for a bill that is not 'current' is written as
--      'held' (reason provider_budget_policy_hold). The ingestion driver only
--      claims 'eligible' rows, so a held row can never reach the LegiScan
--      get_bill_text / get_amendment fallback. Applies to every writer
--      (trigger, version-admission driver, backfill) identically.
--   E. hold_deliberated_eligible_versions_v1(limit): moves rows that are
--      ALREADY eligible-and-unstarted for non-current bills to 'held', with a
--      receipt per row so undo is exact.
--   F. civic_genome_version_queue_parity_backfill_v1(batch<=25, cap, headroom):
--      bounded, idempotent backfill of text versions with no queue row.
--   G. release_budget_headroom_holds_v1(limit): later releases 'current' rows
--      that the backfill held only for lack of budget headroom.
--   H. Event trigger civic_genome_one_intake_path_guard_v1: refuses any new or
--      replaced public function that writes the version queue or lineage
--      columns and branches on an intake source.
--   I. Postflight assertions.
-- =============================================================================

-- A. Preflight ---------------------------------------------------------------
do $preflight$
declare
  v_md5 text := md5(pg_get_functiondef(
    'public.enqueue_docket_current_authoritative_version_v1()'::regprocedure));
begin
  if v_md5 <> '4315a2fc6e7fe6cb75bd34aeb53ec614' then
    raise exception 'preflight_enqueue_fn_drifted:%', v_md5;
  end if;
  if not exists (select 1 from pg_trigger
                  where tgname = 'enqueue_docket_current_authoritative_version_v1'
                    and tgrelid = 'public.civic_genome_bill_version'::regclass) then
    raise exception 'preflight_enqueue_trigger_missing';
  end if;
  if exists (select 1 from pg_event_trigger where evtname = 'civic_genome_one_intake_path_guard_v1') then
    raise exception 'preflight_guard_already_installed';
  end if;
end
$preflight$;

-- Receipt table: one row per queue row this migration's functions create or hold.
create table if not exists public.civic_genome_version_queue_policy_receipt_v1 (
  receipt_id bigint generated always as identity primary key,
  batch_id uuid not null,
  action text not null check (action in ('backfill_enqueued', 'existing_row_held', 'headroom_released')),
  bill_version_id uuid not null,
  queue_id uuid not null,
  prior_queue_state text,
  prior_next_attempt_at timestamptz,
  prior_last_failure_class text,
  prior_last_error_code text,
  new_queue_state text not null,
  deliberation_class text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_queue_policy_receipt_queue on public.civic_genome_version_queue_policy_receipt_v1 (queue_id);
alter table public.civic_genome_version_queue_policy_receipt_v1 enable row level security;
revoke all on public.civic_genome_version_queue_policy_receipt_v1 from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.civic_genome_version_queue_policy_receipt_v1 from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.civic_genome_version_queue_policy_receipt_v1 from authenticated';
  end if;
end $$;

-- B. Bill-state classifier (source-blind) -------------------------------------
create or replace function public.docket_bill_deliberation_class_v1(p_source_bill_id integer)
returns text
language plpgsql
stable
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  v_bill jsonb;
  v_prior text;
  v_sine_die text;
begin
  select d.bill into v_bill
    from public.docket_bill_detail_cache d
   where d.bill_id = p_source_bill_id;
  if v_bill is null then
    return 'unverified';                       -- no evidence: fail closed
  end if;

  v_prior := v_bill->'session'->>'prior';
  v_sine_die := v_bill->'session'->>'sine_die';
  -- legiscan_session_is_current(): either flag set => ended.
  if v_prior in ('1', 'true') or v_sine_die in ('1', 'true') then
    return 'deliberated';
  end if;
  if not (coalesce(v_prior in ('0', 'false'), false)
          or coalesce(v_sine_die in ('0', 'false'), false)) then
    return 'unverified';
  end if;

  -- summary_is_whole_bill_terminal(): status 5/6 or a terminal clause.
  if (v_bill->>'status') in ('5', '6') then
    return 'deliberated';
  end if;
  if exists (
    select 1
      from unnest(regexp_split_to_array(
             coalesce(v_bill->>'status_desc', '') || E'\n' ||
             coalesce(v_bill->>'current_status', '') || E'\n' ||
             coalesce(v_bill->>'last_action', v_bill->'history'->-1->>'action', ''),
             E'[;\n]')) clause(t)
     where btrim(t) ~* '^\s*(chapter(ed)?|enacted|withdrawn|dead|vetoed|expired|became law|postponed indefinitely|indefinitely postponed)\y'
        or btrim(t) ~* '^\s*failed(\s+(final passage|to pass))?\s*[.;]?\s*$'
        or btrim(t) ~* '\y(signed|approved) by (the )?(governor|president)\y|\y(governor|president) signed\y'
        or btrim(t) ~* '\y(bill|measure|resolution)\s+(has\s+)?(enacted|failed(\s+(final passage|to pass))?|withdrawn|vetoed|expired|died|dead|(been\s+)?postponed\s+indefinitely|indefinitely\s+postponed)(\s*[.;]|$)'
  ) then
    return 'deliberated';
  end if;
  return 'current';
end
$fn$;
revoke all on function public.docket_bill_deliberation_class_v1(integer) from public;

-- C. Enqueue trigger function without the source branch -----------------------
create or replace function public.enqueue_docket_current_authoritative_version_v1()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_priority integer;
begin
  if new.document_family <> 'text' then
    return new;
  end if;

  -- One intake path (Harvest Ledger guard 1): no intake-source branch here.
  -- Bill state is applied by zz_version_queue_admission_policy_v1 on the queue.

  if not exists (
    select 1
    from public.docket_current_authoritative_source_v1 authority
    where authority.bill_version_id = new.bill_version_id
      and authority.source_bill_id = new.source_bill_id
      and authority.source_document_key = new.source_document_key
  ) then
    return new;
  end if;

  v_priority := (new.stage_rank * 1000) + new.provider_sequence;

  insert into public.civic_genome_legislative_version_queue (
    bill_version_id, queue_state, priority, attempt_count, next_attempt_at,
    completed_at, locked_at, locked_by, last_failure_class, last_error_code
  )
  values (new.bill_version_id, 'eligible', v_priority, 0, now(),
          null, null, null, null, null)
  on conflict (bill_version_id) do update
     set queue_state = 'eligible',
         priority = excluded.priority,
         attempt_count = 0,
         next_attempt_at = now(),
         completed_at = null,
         locked_at = null,
         locked_by = null,
         last_failure_class = null,
         last_error_code = null,
         updated_at = now();

  return new;
end;
$function$;

-- D. Queue admission policy (every writer, by bill state) ---------------------
create or replace function public.version_queue_admission_policy_v1()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  v_class text;
begin
  if new.queue_state <> 'eligible' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.queue_state = 'eligible' then
    return new;                                  -- not a transition
  end if;
  select public.docket_bill_deliberation_class_v1(v.source_bill_id)
    into v_class
    from public.civic_genome_bill_version v
   where v.bill_version_id = new.bill_version_id;
  if coalesce(v_class, 'unverified') <> 'current' then
    new.queue_state := 'held';
    new.next_attempt_at := 'infinity';
    new.locked_at := null;
    new.locked_by := null;
    new.last_failure_class := 'provider_budget_policy_hold';
    new.last_error_code := 'paid_provider_fallback_not_eligible_v1:' || coalesce(v_class, 'unverified');
  end if;
  return new;
end
$fn$;
revoke all on function public.version_queue_admission_policy_v1() from public;

drop trigger if exists zz_version_queue_admission_policy_v1 on public.civic_genome_legislative_version_queue;
create trigger zz_version_queue_admission_policy_v1
  before insert or update of queue_state on public.civic_genome_legislative_version_queue
  for each row execute function public.version_queue_admission_policy_v1();

-- E. Hold rows that are already eligible but unstarted for non-current bills --
create or replace function public.hold_deliberated_eligible_versions_v1(p_limit integer default 1000)
returns table(batch_id uuid, held integer)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  v_batch uuid := gen_random_uuid();
  v_held integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 5000 then
    raise exception 'hold_limit_out_of_range';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('civic-genome-version-queue-policy', 0));
  with target as (
    select q.queue_id, q.bill_version_id, q.queue_state, q.next_attempt_at,
           q.last_failure_class, q.last_error_code,
           public.docket_bill_deliberation_class_v1(v.source_bill_id) as cls
      from public.civic_genome_legislative_version_queue q
      join public.civic_genome_bill_version v on v.bill_version_id = q.bill_version_id
     where q.queue_state = 'eligible'
       and q.locked_at is null
       and v.processing_state = 'registered'
       and public.docket_bill_deliberation_class_v1(v.source_bill_id) <> 'current'
     order by q.queue_id
     limit p_limit
       for update of q skip locked
  ), upd as (
    update public.civic_genome_legislative_version_queue q
       set queue_state = 'held',
           next_attempt_at = 'infinity',
           last_failure_class = 'provider_budget_policy_hold',
           last_error_code = 'paid_provider_fallback_not_eligible_v1:' || t.cls,
           updated_at = now()
      from target t
     where q.queue_id = t.queue_id
    returning q.queue_id
  ), rec as (
    insert into public.civic_genome_version_queue_policy_receipt_v1
      (batch_id, action, bill_version_id, queue_id, prior_queue_state, prior_next_attempt_at,
       prior_last_failure_class, prior_last_error_code, new_queue_state, deliberation_class)
    select v_batch, 'existing_row_held', t.bill_version_id, t.queue_id, t.queue_state, t.next_attempt_at,
           t.last_failure_class, t.last_error_code, 'held', t.cls
      from target t join upd u on u.queue_id = t.queue_id
    returning 1
  )
  select count(*)::integer into v_held from rec;
  return query select v_batch, v_held;
end
$fn$;
revoke all on function public.hold_deliberated_eligible_versions_v1(integer) from public;

-- F. Bounded, idempotent backfill (batch <= 25) -------------------------------
create or replace function public.civic_genome_version_queue_parity_backfill_v1(
  p_batch_size integer default 25,
  p_monthly_cap integer default 10000,      -- Alexander: real LegiScan cap
  p_headroom integer default 500            -- calls kept free for current bills
)
returns table(batch_id uuid, enqueued_eligible integer, enqueued_held integer,
              month_used integer, remaining_unqueued bigint)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  v_batch uuid := gen_random_uuid();
  v_used integer;
  v_headroom_ok boolean;
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 25 then
    raise exception 'parity_backfill_batch_out_of_range';
  end if;
  if p_monthly_cap is null or p_monthly_cap < 1 or p_monthly_cap > 10000
     or p_headroom is null or p_headroom < 0 or p_headroom >= p_monthly_cap then
    raise exception 'parity_backfill_budget_args_invalid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('civic-genome-version-queue-policy', 0));

  select count(*)::integer into v_used
    from public.legiscan_api_request_ledger l
   where l.month_start = date_trunc('month', current_timestamp at time zone 'UTC')::date;
  v_headroom_ok := v_used < (p_monthly_cap - p_headroom);

  create temporary table if not exists pg_temp.parity_pick (
    bill_version_id uuid, cls text, priority integer, queue_state text) on commit drop;
  truncate pg_temp.parity_pick;

  insert into pg_temp.parity_pick
  select c.bill_version_id, c.cls, c.priority,
         case when c.cls = 'current' and v_headroom_ok then 'eligible' else 'held' end
    from (
      select v.bill_version_id, v.genome_bill_id, v.stage_rank, v.provider_sequence,
             (v.stage_rank * 1000) + v.provider_sequence as priority,
             public.docket_bill_deliberation_class_v1(v.source_bill_id) as cls
        from public.civic_genome_bill_version v
       where v.document_family = 'text'
         and v.processing_state = 'registered'
         and not exists (select 1 from public.civic_genome_legislative_version_queue q
                          where q.bill_version_id = v.bill_version_id)
    ) c
   order by (c.cls = 'current') desc, c.genome_bill_id, c.stage_rank, c.provider_sequence
   limit p_batch_size;

  with ins as (
    insert into public.civic_genome_legislative_version_queue
      (bill_version_id, queue_state, priority, attempt_count, next_attempt_at,
       last_failure_class, last_error_code)
    select p.bill_version_id, p.queue_state, p.priority, 0,
           case when p.queue_state = 'eligible' then now() else 'infinity'::timestamptz end,
           case when p.queue_state = 'eligible' then null
                when p.cls = 'current' then 'provider_budget_headroom_hold'
                else 'provider_budget_policy_hold' end,
           case when p.queue_state = 'eligible' then null
                when p.cls = 'current' then 'monthly_headroom_below_' || p_headroom::text
                else 'paid_provider_fallback_not_eligible_v1:' || p.cls end
      from pg_temp.parity_pick p
    on conflict (bill_version_id) do nothing
    returning queue_id, bill_version_id, queue_state
  )
  insert into public.civic_genome_version_queue_policy_receipt_v1
    (batch_id, action, bill_version_id, queue_id, new_queue_state, deliberation_class)
  select v_batch, 'backfill_enqueued', i.bill_version_id, i.queue_id, i.queue_state, p.cls
    from ins i join pg_temp.parity_pick p on p.bill_version_id = i.bill_version_id;

  return query
  select v_batch,
         (select count(*)::integer from public.civic_genome_version_queue_policy_receipt_v1 r
           where r.batch_id = v_batch and r.new_queue_state = 'eligible'),
         (select count(*)::integer from public.civic_genome_version_queue_policy_receipt_v1 r
           where r.batch_id = v_batch and r.new_queue_state = 'held'),
         v_used,
         (select count(*) from public.civic_genome_bill_version v
           where v.document_family = 'text' and v.processing_state = 'registered'
             and not exists (select 1 from public.civic_genome_legislative_version_queue q
                              where q.bill_version_id = v.bill_version_id));
end
$fn$;
revoke all on function public.civic_genome_version_queue_parity_backfill_v1(integer, integer, integer) from public;

-- G. Release 'current' rows held only for budget headroom ----------------------
create or replace function public.release_budget_headroom_holds_v1(
  p_limit integer default 25, p_monthly_cap integer default 10000, p_headroom integer default 500)
returns table(batch_id uuid, released integer)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  v_batch uuid := gen_random_uuid();
  v_used integer;
  v_n integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 25 then
    raise exception 'release_limit_out_of_range';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('civic-genome-version-queue-policy', 0));
  select count(*)::integer into v_used from public.legiscan_api_request_ledger l
   where l.month_start = date_trunc('month', current_timestamp at time zone 'UTC')::date;
  if v_used >= (p_monthly_cap - p_headroom) then
    return query select v_batch, 0;
    return;
  end if;
  with target as (
    select q.queue_id, q.bill_version_id, q.next_attempt_at, q.last_failure_class, q.last_error_code
      from public.civic_genome_legislative_version_queue q
     where q.queue_state = 'held' and q.last_failure_class = 'provider_budget_headroom_hold'
     order by q.priority, q.queue_id
     limit p_limit
       for update of q skip locked
  ), upd as (
    -- the policy trigger re-checks bill state on this transition
    update public.civic_genome_legislative_version_queue q
       set queue_state = 'eligible', next_attempt_at = now(),
           last_failure_class = null, last_error_code = null, updated_at = now()
      from target t where q.queue_id = t.queue_id
    returning q.queue_id, q.queue_state
  ), rec as (
    insert into public.civic_genome_version_queue_policy_receipt_v1
      (batch_id, action, bill_version_id, queue_id, prior_queue_state, prior_next_attempt_at,
       prior_last_failure_class, prior_last_error_code, new_queue_state, deliberation_class)
    select v_batch, 'headroom_released', t.bill_version_id, t.queue_id, 'held', t.next_attempt_at,
           t.last_failure_class, t.last_error_code, u.queue_state,
           case when u.queue_state = 'eligible' then 'current' else 'not_current_at_release' end
      from target t join upd u on u.queue_id = t.queue_id
    returning 1
  )
  select count(*)::integer into v_n from rec;
  return query select v_batch, v_n;
end
$fn$;
revoke all on function public.release_budget_headroom_holds_v1(integer, integer, integer) from public;

-- H. One-intake-path guard (refuses source-specific lineage/queue rules) -------
create or replace function public.civic_genome_one_intake_path_guard_v1()
returns event_trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $fn$
declare
  r record;
  v_src text;
begin
  for r in select * from pg_event_trigger_ddl_commands()
            where object_type = 'function' and schema_name = 'public'
  loop
    select p.prosrc into v_src from pg_proc p where p.oid = r.objid;
    if v_src is null then continue; end if;
    if v_src ~* '(civic_genome_legislative_version_queue|predecessor_bill_version_id|base_bill_version_id)'
       and v_src ~* '(legiscan_bulk_json|legiscan_get_bill[a-z_]*''|\m[a-z_]+\.source\M\s*(=|<>|!=|~|is\M|in\M|like\M)|\mintake_source\M|\mis_bulk\M|\mfrom_archive\M)'
    then
      raise exception using errcode = 'P0001',
        message = 'one_intake_path_violation: ' || r.object_identity
                  || ' writes the version queue or lineage and branches on intake source',
        hint = 'Decide by bill state (docket_bill_deliberation_class_v1), never by intake source. Harvest Ledger guard 1.';
    end if;
  end loop;
end
$fn$;

create event trigger civic_genome_one_intake_path_guard_v1
  on ddl_command_end
  when tag in ('CREATE FUNCTION', 'ALTER FUNCTION', 'CREATE PROCEDURE', 'ALTER PROCEDURE')
  execute function public.civic_genome_one_intake_path_guard_v1();

-- I. Postflight ---------------------------------------------------------------
do $postflight$
begin
  if pg_get_functiondef('public.enqueue_docket_current_authoritative_version_v1()'::regprocedure)
       ~* 'legiscan_bulk_json' then
    raise exception 'postflight_source_branch_still_present';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'zz_version_queue_admission_policy_v1') then
    raise exception 'postflight_policy_trigger_missing';
  end if;
  if not (select relrowsecurity from pg_class
           where oid = 'public.civic_genome_version_queue_policy_receipt_v1'::regclass) then
    raise exception 'postflight_receipt_rls_disabled';
  end if;
  if not exists (select 1 from pg_event_trigger
                  where evtname = 'civic_genome_one_intake_path_guard_v1' and evtenabled = 'O') then
    raise exception 'postflight_guard_not_enabled';
  end if;
end
$postflight$;

