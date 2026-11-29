-- Run ONLY in a disposable database. The materialized view and both query versions are preserved.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_catalog;
WITH original AS MATERIALIZED (
 WITH snapshot AS (
         SELECT p.jurisdiction_code,
            p.logical_record_id,
            p.run_id,
            p.record_fingerprint,
            p.source_row_index,
            p.row_payload,
            p.updated_at
           FROM state_directory_profile_promotion p
          WHERE p.row_class = 'jurisdiction_snapshot'::text
        ), base AS (
         SELECT s.jurisdiction_code,
            s.logical_record_id,
            s.run_id,
            s.record_fingerprint,
            COALESCE(s.row_payload ->> 'state'::text, s.row_payload ->> 'territory'::text, s.row_payload ->> 'jurisdiction'::text) AS identity_raw,
            s.row_payload ->> 'medicaid'::text AS medicaid_raw,
            s.row_payload ->> 'min__wage'::text AS minimum_wage_raw,
            s.row_payload ->> 'population'::text AS population_raw,
            s.updated_at
           FROM snapshot s
          WHERE s.source_row_index = 1
        ), label_rows AS (
         SELECT s.jurisdiction_code,
            s.logical_record_id,
            s.source_row_index,
            e.key AS source_column,
            btrim(e.value) AS metric_label
           FROM snapshot s
             CROSS JOIN LATERAL jsonb_each_text(s.row_payload) e(key, value)
          WHERE s.source_row_index = ANY (ARRAY[2, 4])
        ), pairs AS (
         SELECT l.jurisdiction_code,
            l.logical_record_id,
            lower(regexp_replace(l.metric_label, '[^a-zA-Z0-9]+'::text, '_'::text, 'g'::text)) AS metric_key,
            l.metric_label,
            v.row_payload ->> l.source_column AS metric_value
           FROM label_rows l
             JOIN snapshot v ON v.jurisdiction_code = l.jurisdiction_code AND v.logical_record_id = l.logical_record_id AND v.source_row_index = (l.source_row_index + 1)
          WHERE v.row_payload ? l.source_column
        ), pair_pivot AS (
         SELECT pairs.jurisdiction_code,
            pairs.logical_record_id,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'ui_maximum%'::text) AS ui_maximum_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'ui_duration%'::text) AS ui_duration_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'ui_appeal_deadline%'::text) AS ui_appeal_deadline_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'tanf%'::text OR pairs.metric_key ~~ 'tanf_maximum%'::text) AS tanf_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'wage_sol%'::text) AS wage_sol_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'civil_rights_sol%'::text) AS civil_rights_sol_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'tribal_nation%'::text OR pairs.metric_key ~~ 'tribal_nations%'::text) AS tribal_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'critical_region%'::text OR pairs.metric_key ~~ 'regional_%'::text OR pairs.metric_key ~~ 'unique_%'::text) AS regional_or_unique_raw,
            jsonb_object_agg(pairs.metric_label, pairs.metric_value ORDER BY pairs.metric_label) AS labeled_metrics
           FROM pairs
          GROUP BY pairs.jurisdiction_code, pairs.logical_record_id
        ), registry_metrics AS (
         SELECT p.jurisdiction_code,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'portability score'::text) AS portability_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'tribal coverage'::text) AS tribal_coverage_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'critical deadlines'::text) AS critical_deadlines_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'source verification'::text) AS source_verification_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'layer 0 policy alerts'::text OR lower(p.row_payload ->> 'registry_metric'::text) = 'layer 0 critical flags'::text) AS policy_alert_count_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'layer 1 program cards'::text) AS program_card_count_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'layer 2 workflows'::text) AS workflow_count_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = ANY (ARRAY['regional profiles'::text, 'metro profiles'::text, 'metro/regional profiles'::text, 'critical special region'::text])) AS regional_profile_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) ~~ 'unique % features'::text) AS unique_features_raw,
            max(p.updated_at) AS metric_updated_at
           FROM state_directory_profile_promotion p
          WHERE p.row_class = 'registry_metric'::text
          GROUP BY p.jurisdiction_code
        ), alerts_ranked AS (
         SELECT c.state_code AS jurisdiction_code,
            COALESCE(NULLIF(c.name, ''::text), NULLIF(c.organization_name, ''::text), NULLIF(c.description, ''::text)) AS alert_text,
            c.object_ref,
            c.source_locator,
            c.source_candidate_hash,
            row_number() OVER (PARTITION BY c.state_code ORDER BY (
                CASE
                    WHEN c.section_name = 'pass3_policy_alert'::text THEN 0
                    ELSE 1
                END), c.source_created_at DESC NULLS LAST, c.object_ref) AS rn
           FROM v_lighthouse_civic_object_current_v1 c
          WHERE c.object_class = 'policy_alert'::text AND c.state_code IS NOT NULL AND c.typed_ready AND COALESCE(NULLIF(c.name, ''::text), NULLIF(c.organization_name, ''::text), NULLIF(c.description, ''::text)) IS NOT NULL AND (c.section_name = 'pass3_policy_alert'::text OR length(COALESCE(c.name, ''::text)) >= 8 AND length(COALESCE(c.name, ''::text)) <= 320 AND COALESCE(c.name, ''::text) !~ '<w:'::text)
        ), alerts AS (
         SELECT alerts_ranked.jurisdiction_code,
            jsonb_agg(alerts_ranked.alert_text ORDER BY alerts_ranked.rn) FILTER (WHERE alerts_ranked.rn <= 8) AS alerts,
            jsonb_agg(jsonb_build_object('object_ref', alerts_ranked.object_ref, 'source_locator', alerts_ranked.source_locator, 'source_candidate_hash', alerts_ranked.source_candidate_hash) ORDER BY alerts_ranked.rn) FILTER (WHERE alerts_ranked.rn <= 8) AS alert_provenance
           FROM alerts_ranked
          WHERE alerts_ranked.rn <= 8
          GROUP BY alerts_ranked.jurisdiction_code
        ), promoted AS (
         SELECT b.jurisdiction_code,
            btrim(regexp_replace(COALESCE(b.identity_raw, b.jurisdiction_code), '\s*\([^)]*\).*$'::text, ''::text)) AS jurisdiction_name,
            COALESCE((regexp_match(COALESCE(b.identity_raw, ''::text), '(?i)FIPS\s*([0-9]{2})'::text))[1], NULL::text) AS fips,
            b.population_raw,
            b.medicaid_raw,
                CASE
                    WHEN lower(COALESCE(b.medicaid_raw, ''::text)) ~~ '%not expanded%'::text THEN false
                    WHEN lower(COALESCE(b.medicaid_raw, ''::text)) ~~ '%expanded%'::text AND lower(COALESCE(b.medicaid_raw, ''::text)) !~~ '%not full expansion%'::text THEN true
                    ELSE NULL::boolean
                END AS medicaid_expanded,
            b.minimum_wage_raw,
                CASE
                    WHEN b.minimum_wage_raw ~ '\$[0-9]+([.][0-9]+)?'::text THEN (regexp_match(b.minimum_wage_raw, '\$([0-9]+(?:[.][0-9]+)?)'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS minimum_wage_sort,
            pp.ui_maximum_raw,
                CASE
                    WHEN pp.ui_maximum_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(pp.ui_maximum_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS ui_maximum_sort,
            pp.ui_duration_raw,
                CASE
                    WHEN pp.ui_duration_raw ~ '^\s*[0-9]+\s+weeks?'::text THEN (regexp_match(pp.ui_duration_raw, '^\s*([0-9]+)'::text))[1]::integer
                    ELSE NULL::integer
                END AS ui_duration_sort_weeks,
            pp.ui_appeal_deadline_raw,
            pp.tanf_raw,
                CASE
                    WHEN pp.tanf_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(pp.tanf_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS tanf_sort,
            pp.wage_sol_raw,
                CASE
                    WHEN pp.wage_sol_raw ~* '[0-9]+\s*years?'::text THEN (regexp_match(pp.wage_sol_raw, '(?i)([0-9]+)\s*years?'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS wage_sol_sort_years,
            pp.civil_rights_sol_raw,
                CASE
                    WHEN pp.civil_rights_sol_raw ~* '[0-9]+\s*days?'::text THEN (regexp_match(pp.civil_rights_sol_raw, '(?i)([0-9]+)\s*days?'::text))[1]::numeric
                    WHEN pp.civil_rights_sol_raw ~* '[0-9]+\s*years?'::text THEN (regexp_match(pp.civil_rights_sol_raw, '(?i)([0-9]+)\s*years?'::text))[1]::numeric * 365::numeric
                    WHEN pp.civil_rights_sol_raw ~* '[0-9]+\s*months?'::text THEN (regexp_match(pp.civil_rights_sol_raw, '(?i)([0-9]+)\s*months?'::text))[1]::numeric * 30::numeric
                    ELSE NULL::numeric
                END AS civil_rights_sol_sort_days,
            COALESCE(pp.tribal_raw, rm.tribal_coverage_raw) AS tribal_raw,
            rm.portability_raw,
                CASE
                    WHEN rm.portability_raw ~ '[0-9]+([.][0-9]+)?%'::text THEN (regexp_match(rm.portability_raw, '([0-9]+(?:[.][0-9]+)?)%'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS portability_sort,
            NULL::boolean AS lgbtq_state_protection,
            COALESCE(pp.regional_or_unique_raw, rm.regional_profile_raw, rm.unique_features_raw) AS regional_or_unique_raw,
            rm.critical_deadlines_raw,
            rm.source_verification_raw,
            rm.policy_alert_count_raw,
            rm.program_card_count_raw,
            rm.workflow_count_raw,
            COALESCE(a.alerts, '[]'::jsonb) AS alerts,
            pp.labeled_metrics,
            jsonb_build_object('source', 'state_directory_profile_promotion', 'logical_record_id', b.logical_record_id, 'run_id', b.run_id, 'record_fingerprint', b.record_fingerprint, 'profile_updated_at', b.updated_at, 'alert_sources', COALESCE(a.alert_provenance, '[]'::jsonb)) AS provenance,
            'promoted_profile'::text AS profile_state,
            GREATEST(b.updated_at, rm.metric_updated_at) AS updated_at
           FROM base b
             LEFT JOIN pair_pivot pp USING (jurisdiction_code, logical_record_id)
             LEFT JOIN registry_metrics rm USING (jurisdiction_code)
             LEFT JOIN alerts a USING (jurisdiction_code)
        ), co_sources AS (
         SELECT ( SELECT COALESCE(c.eligibility_summary, c.description) AS "coalesce"
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'resource'::text AND c.organization_name ~~* 'Colorado Department of Health Care Policy and Financing%'::text AND COALESCE(c.eligibility_summary, c.description) IS NOT NULL
                  ORDER BY (length(COALESCE(c.eligibility_summary, c.description))) DESC, c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS medicaid_raw,
            ( SELECT c.description
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'resource'::text AND c.organization_name ~~* 'Colorado Department of Labor and Employment%'::text AND c.description ~~* '%minimum wage%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST, (length(c.description)) DESC
                 LIMIT 1) AS minimum_wage_raw,
            ( SELECT c.eligibility_summary
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'program'::text AND c.section_name = 'pass3_program_card'::text AND c.eligibility_summary ~~* '%week%'::text AND c.eligibility_summary ~~* '%weeks maximum%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS ui_raw,
            ( SELECT c.deadline
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'workflow'::text AND c.section_name = 'pass3_workflow_step'::text AND c.deadline ~~* '%20 days%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS ui_appeal_raw,
            ( SELECT c.eligibility_summary
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'program'::text AND c.section_name = 'pass3_program_card'::text AND c.eligibility_summary ~~* '%family of 3%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS tanf_raw,
            ( SELECT COALESCE(c.name, c.description) AS "coalesce"
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'policy_alert'::text AND c.section_name = 'pass3_policy_alert'::text AND COALESCE(c.name, c.description) ~~* '%3-Year Wage SOL%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS wage_sol_raw,
            ( SELECT c.description
                   FROM v_lighthouse_civic_object_current_v1 c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'resource'::text AND c.organization_name ~~* 'Colorado Civil Rights Division%'::text AND c.description ~~* '%employment 300 days%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST, (length(c.description)) DESC
                 LIMIT 1) AS civil_rights_sol_raw
        ), colorado AS (
         SELECT 'CO'::text AS jurisdiction_code,
            'Colorado'::text AS jurisdiction_name,
            '08'::text AS fips,
            NULL::text AS population_raw,
            cs.medicaid_raw,
                CASE
                    WHEN lower(COALESCE(cs.medicaid_raw, ''::text)) ~~ '%no coverage gap%'::text OR lower(COALESCE(cs.medicaid_raw, ''::text)) ~~ '%expanded%'::text THEN true
                    ELSE NULL::boolean
                END AS medicaid_expanded,
            cs.minimum_wage_raw,
                CASE
                    WHEN cs.minimum_wage_raw ~ '\$[0-9]+([.][0-9]+)?'::text THEN (regexp_match(cs.minimum_wage_raw, '\$([0-9]+(?:[.][0-9]+)?)'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS minimum_wage_sort,
            cs.ui_raw AS ui_maximum_raw,
                CASE
                    WHEN cs.ui_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(cs.ui_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS ui_maximum_sort,
            cs.ui_raw AS ui_duration_raw,
                CASE
                    WHEN cs.ui_raw ~* '[0-9]+\s+weeks?\s+maximum'::text THEN (regexp_match(cs.ui_raw, '(?i)([0-9]+)\s+weeks?\s+maximum'::text))[1]::integer
                    ELSE NULL::integer
                END AS ui_duration_sort_weeks,
            cs.ui_appeal_raw AS ui_appeal_deadline_raw,
            cs.tanf_raw,
                CASE
                    WHEN cs.tanf_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(cs.tanf_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS tanf_sort,
            cs.wage_sol_raw,
                CASE
                    WHEN cs.wage_sol_raw ~* '[0-9]+[- ]year'::text THEN (regexp_match(cs.wage_sol_raw, '(?i)([0-9]+)[- ]year'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS wage_sol_sort_years,
            cs.civil_rights_sol_raw,
                CASE
                    WHEN cs.civil_rights_sol_raw ~* 'employment\s+([0-9]+)\s+days'::text THEN (regexp_match(cs.civil_rights_sol_raw, '(?i)employment\s+([0-9]+)\s+days'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS civil_rights_sol_sort_days,
            COALESCE(rm.tribal_coverage_raw, 'Southern Ute Indian Tribe; Ute Mountain Ute Tribe'::text) AS tribal_raw,
            rm.portability_raw,
                CASE
                    WHEN rm.portability_raw ~ '[0-9]+([.][0-9]+)?%'::text THEN (regexp_match(rm.portability_raw, '([0-9]+(?:[.][0-9]+)?)%'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS portability_sort,
            NULL::boolean AS lgbtq_state_protection,
            COALESCE(rm.regional_profile_raw, rm.unique_features_raw) AS regional_or_unique_raw,
            rm.critical_deadlines_raw,
            rm.source_verification_raw,
            rm.policy_alert_count_raw,
            rm.program_card_count_raw,
            rm.workflow_count_raw,
            COALESCE(a.alerts, '[]'::jsonb) AS alerts,
            jsonb_build_object('UI Maximum / Duration', cs.ui_raw, 'UI Appeal Deadline', cs.ui_appeal_raw, 'TANF', cs.tanf_raw, 'Wage SOL', cs.wage_sol_raw, 'Civil Rights Windows', cs.civil_rights_sol_raw) AS labeled_metrics,
            jsonb_build_object('source', 'current_corpus_fallback', 'jurisdiction_code', 'CO', 'alert_sources', COALESCE(a.alert_provenance, '[]'::jsonb), 'note', 'Colorado has no jurisdiction_snapshot promotion row; values are selected from current provenance-bound civic objects and promoted registry metrics.') AS provenance,
            'corpus_fallback'::text AS profile_state,
            rm.metric_updated_at AS updated_at
           FROM co_sources cs
             LEFT JOIN registry_metrics rm ON rm.jurisdiction_code = 'CO'::text
             LEFT JOIN alerts a ON a.jurisdiction_code = 'CO'::text
        ), all_profiles AS (
         SELECT promoted.jurisdiction_code,
            promoted.jurisdiction_name,
            promoted.fips,
            promoted.population_raw,
            promoted.medicaid_raw,
            promoted.medicaid_expanded,
            promoted.minimum_wage_raw,
            promoted.minimum_wage_sort,
            promoted.ui_maximum_raw,
            promoted.ui_maximum_sort,
            promoted.ui_duration_raw,
            promoted.ui_duration_sort_weeks,
            promoted.ui_appeal_deadline_raw,
            promoted.tanf_raw,
            promoted.tanf_sort,
            promoted.wage_sol_raw,
            promoted.wage_sol_sort_years,
            promoted.civil_rights_sol_raw,
            promoted.civil_rights_sol_sort_days,
            promoted.tribal_raw,
            promoted.portability_raw,
            promoted.portability_sort,
            promoted.lgbtq_state_protection,
            promoted.regional_or_unique_raw,
            promoted.critical_deadlines_raw,
            promoted.source_verification_raw,
            promoted.policy_alert_count_raw,
            promoted.program_card_count_raw,
            promoted.workflow_count_raw,
            promoted.alerts,
            promoted.labeled_metrics,
            promoted.provenance,
            promoted.profile_state,
            promoted.updated_at
           FROM promoted
          WHERE promoted.jurisdiction_code <> 'CO'::text
        UNION ALL
         SELECT colorado.jurisdiction_code,
            colorado.jurisdiction_name,
            colorado.fips,
            colorado.population_raw,
            colorado.medicaid_raw,
            colorado.medicaid_expanded,
            colorado.minimum_wage_raw,
            colorado.minimum_wage_sort,
            colorado.ui_maximum_raw,
            colorado.ui_maximum_sort,
            colorado.ui_duration_raw,
            colorado.ui_duration_sort_weeks,
            colorado.ui_appeal_deadline_raw,
            colorado.tanf_raw,
            colorado.tanf_sort,
            colorado.wage_sol_raw,
            colorado.wage_sol_sort_years,
            colorado.civil_rights_sol_raw,
            colorado.civil_rights_sol_sort_days,
            colorado.tribal_raw,
            colorado.portability_raw,
            colorado.portability_sort,
            colorado.lgbtq_state_protection,
            colorado.regional_or_unique_raw,
            colorado.critical_deadlines_raw,
            colorado.source_verification_raw,
            colorado.policy_alert_count_raw,
            colorado.program_card_count_raw,
            colorado.workflow_count_raw,
            colorado.alerts,
            colorado.labeled_metrics,
            colorado.provenance,
            colorado.profile_state,
            colorado.updated_at
           FROM colorado
        )
 SELECT jurisdiction_code,
    jurisdiction_name,
    fips,
    population_raw,
    medicaid_raw,
    medicaid_expanded,
    minimum_wage_raw,
    minimum_wage_sort,
    ui_maximum_raw,
    ui_maximum_sort,
    ui_duration_raw,
    ui_duration_sort_weeks,
    ui_appeal_deadline_raw,
    tanf_raw,
    tanf_sort,
    wage_sol_raw,
    wage_sol_sort_years,
    civil_rights_sol_raw,
    civil_rights_sol_sort_days,
    tribal_raw,
    portability_raw,
    portability_sort,
    lgbtq_state_protection,
    regional_or_unique_raw,
    critical_deadlines_raw,
    source_verification_raw,
    policy_alert_count_raw,
    program_card_count_raw,
    workflow_count_raw,
    alerts,
    labeled_metrics,
    provenance,
    profile_state,
    updated_at,
        CASE
            WHEN jurisdiction_code = 'CO'::text THEN 'source_bound_fallback'::text
            WHEN medicaid_raw IS NULL AND minimum_wage_raw IS NULL AND population_raw IS NULL THEN 'insufficient'::text
            ELSE 'source_bound'::text
        END AS data_state
   FROM all_profiles
), candidate AS MATERIALIZED (
WITH relevant_current_objects AS MATERIALIZED (
    SELECT deadline, description, eligibility_summary, name, object_class, object_ref, organization_name, section_name, source_candidate_hash, source_created_at, source_locator, state_code, typed_ready
    FROM public.v_lighthouse_civic_object_current_v1
    WHERE (object_class = 'policy_alert' AND state_code IS NOT NULL)
       OR (state_code = 'CO' AND object_class IN ('resource','program','workflow'))
), snapshot AS (
         SELECT p.jurisdiction_code,
            p.logical_record_id,
            p.run_id,
            p.record_fingerprint,
            p.source_row_index,
            p.row_payload,
            p.updated_at
           FROM state_directory_profile_promotion p
          WHERE p.row_class = 'jurisdiction_snapshot'::text
        ), base AS (
         SELECT s.jurisdiction_code,
            s.logical_record_id,
            s.run_id,
            s.record_fingerprint,
            COALESCE(s.row_payload ->> 'state'::text, s.row_payload ->> 'territory'::text, s.row_payload ->> 'jurisdiction'::text) AS identity_raw,
            s.row_payload ->> 'medicaid'::text AS medicaid_raw,
            s.row_payload ->> 'min__wage'::text AS minimum_wage_raw,
            s.row_payload ->> 'population'::text AS population_raw,
            s.updated_at
           FROM snapshot s
          WHERE s.source_row_index = 1
        ), label_rows AS (
         SELECT s.jurisdiction_code,
            s.logical_record_id,
            s.source_row_index,
            e.key AS source_column,
            btrim(e.value) AS metric_label
           FROM snapshot s
             CROSS JOIN LATERAL jsonb_each_text(s.row_payload) e(key, value)
          WHERE s.source_row_index = ANY (ARRAY[2, 4])
        ), pairs AS (
         SELECT l.jurisdiction_code,
            l.logical_record_id,
            lower(regexp_replace(l.metric_label, '[^a-zA-Z0-9]+'::text, '_'::text, 'g'::text)) AS metric_key,
            l.metric_label,
            v.row_payload ->> l.source_column AS metric_value
           FROM label_rows l
             JOIN snapshot v ON v.jurisdiction_code = l.jurisdiction_code AND v.logical_record_id = l.logical_record_id AND v.source_row_index = (l.source_row_index + 1)
          WHERE v.row_payload ? l.source_column
        ), pair_pivot AS (
         SELECT pairs.jurisdiction_code,
            pairs.logical_record_id,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'ui_maximum%'::text) AS ui_maximum_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'ui_duration%'::text) AS ui_duration_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'ui_appeal_deadline%'::text) AS ui_appeal_deadline_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'tanf%'::text OR pairs.metric_key ~~ 'tanf_maximum%'::text) AS tanf_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'wage_sol%'::text) AS wage_sol_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'civil_rights_sol%'::text) AS civil_rights_sol_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'tribal_nation%'::text OR pairs.metric_key ~~ 'tribal_nations%'::text) AS tribal_raw,
            max(pairs.metric_value) FILTER (WHERE pairs.metric_key ~~ 'critical_region%'::text OR pairs.metric_key ~~ 'regional_%'::text OR pairs.metric_key ~~ 'unique_%'::text) AS regional_or_unique_raw,
            jsonb_object_agg(pairs.metric_label, pairs.metric_value ORDER BY pairs.metric_label) AS labeled_metrics
           FROM pairs
          GROUP BY pairs.jurisdiction_code, pairs.logical_record_id
        ), registry_metrics AS (
         SELECT p.jurisdiction_code,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'portability score'::text) AS portability_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'tribal coverage'::text) AS tribal_coverage_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'critical deadlines'::text) AS critical_deadlines_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'source verification'::text) AS source_verification_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'layer 0 policy alerts'::text OR lower(p.row_payload ->> 'registry_metric'::text) = 'layer 0 critical flags'::text) AS policy_alert_count_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'layer 1 program cards'::text) AS program_card_count_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = 'layer 2 workflows'::text) AS workflow_count_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) = ANY (ARRAY['regional profiles'::text, 'metro profiles'::text, 'metro/regional profiles'::text, 'critical special region'::text])) AS regional_profile_raw,
            max(p.row_payload ->> 'value'::text) FILTER (WHERE lower(p.row_payload ->> 'registry_metric'::text) ~~ 'unique % features'::text) AS unique_features_raw,
            max(p.updated_at) AS metric_updated_at
           FROM state_directory_profile_promotion p
          WHERE p.row_class = 'registry_metric'::text
          GROUP BY p.jurisdiction_code
        ), alerts_ranked AS (
         SELECT c.state_code AS jurisdiction_code,
            COALESCE(NULLIF(c.name, ''::text), NULLIF(c.organization_name, ''::text), NULLIF(c.description, ''::text)) AS alert_text,
            c.object_ref,
            c.source_locator,
            c.source_candidate_hash,
            row_number() OVER (PARTITION BY c.state_code ORDER BY (
                CASE
                    WHEN c.section_name = 'pass3_policy_alert'::text THEN 0
                    ELSE 1
                END), c.source_created_at DESC NULLS LAST, c.object_ref) AS rn
           FROM relevant_current_objects c
          WHERE c.object_class = 'policy_alert'::text AND c.state_code IS NOT NULL AND c.typed_ready AND COALESCE(NULLIF(c.name, ''::text), NULLIF(c.organization_name, ''::text), NULLIF(c.description, ''::text)) IS NOT NULL AND (c.section_name = 'pass3_policy_alert'::text OR length(COALESCE(c.name, ''::text)) >= 8 AND length(COALESCE(c.name, ''::text)) <= 320 AND COALESCE(c.name, ''::text) !~ '<w:'::text)
        ), alerts AS (
         SELECT alerts_ranked.jurisdiction_code,
            jsonb_agg(alerts_ranked.alert_text ORDER BY alerts_ranked.rn) FILTER (WHERE alerts_ranked.rn <= 8) AS alerts,
            jsonb_agg(jsonb_build_object('object_ref', alerts_ranked.object_ref, 'source_locator', alerts_ranked.source_locator, 'source_candidate_hash', alerts_ranked.source_candidate_hash) ORDER BY alerts_ranked.rn) FILTER (WHERE alerts_ranked.rn <= 8) AS alert_provenance
           FROM alerts_ranked
          WHERE alerts_ranked.rn <= 8
          GROUP BY alerts_ranked.jurisdiction_code
        ), promoted AS (
         SELECT b.jurisdiction_code,
            btrim(regexp_replace(COALESCE(b.identity_raw, b.jurisdiction_code), '\s*\([^)]*\).*$'::text, ''::text)) AS jurisdiction_name,
            COALESCE((regexp_match(COALESCE(b.identity_raw, ''::text), '(?i)FIPS\s*([0-9]{2})'::text))[1], NULL::text) AS fips,
            b.population_raw,
            b.medicaid_raw,
                CASE
                    WHEN lower(COALESCE(b.medicaid_raw, ''::text)) ~~ '%not expanded%'::text THEN false
                    WHEN lower(COALESCE(b.medicaid_raw, ''::text)) ~~ '%expanded%'::text AND lower(COALESCE(b.medicaid_raw, ''::text)) !~~ '%not full expansion%'::text THEN true
                    ELSE NULL::boolean
                END AS medicaid_expanded,
            b.minimum_wage_raw,
                CASE
                    WHEN b.minimum_wage_raw ~ '\$[0-9]+([.][0-9]+)?'::text THEN (regexp_match(b.minimum_wage_raw, '\$([0-9]+(?:[.][0-9]+)?)'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS minimum_wage_sort,
            pp.ui_maximum_raw,
                CASE
                    WHEN pp.ui_maximum_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(pp.ui_maximum_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS ui_maximum_sort,
            pp.ui_duration_raw,
                CASE
                    WHEN pp.ui_duration_raw ~ '^\s*[0-9]+\s+weeks?'::text THEN (regexp_match(pp.ui_duration_raw, '^\s*([0-9]+)'::text))[1]::integer
                    ELSE NULL::integer
                END AS ui_duration_sort_weeks,
            pp.ui_appeal_deadline_raw,
            pp.tanf_raw,
                CASE
                    WHEN pp.tanf_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(pp.tanf_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS tanf_sort,
            pp.wage_sol_raw,
                CASE
                    WHEN pp.wage_sol_raw ~* '[0-9]+\s*years?'::text THEN (regexp_match(pp.wage_sol_raw, '(?i)([0-9]+)\s*years?'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS wage_sol_sort_years,
            pp.civil_rights_sol_raw,
                CASE
                    WHEN pp.civil_rights_sol_raw ~* '[0-9]+\s*days?'::text THEN (regexp_match(pp.civil_rights_sol_raw, '(?i)([0-9]+)\s*days?'::text))[1]::numeric
                    WHEN pp.civil_rights_sol_raw ~* '[0-9]+\s*years?'::text THEN (regexp_match(pp.civil_rights_sol_raw, '(?i)([0-9]+)\s*years?'::text))[1]::numeric * 365::numeric
                    WHEN pp.civil_rights_sol_raw ~* '[0-9]+\s*months?'::text THEN (regexp_match(pp.civil_rights_sol_raw, '(?i)([0-9]+)\s*months?'::text))[1]::numeric * 30::numeric
                    ELSE NULL::numeric
                END AS civil_rights_sol_sort_days,
            COALESCE(pp.tribal_raw, rm.tribal_coverage_raw) AS tribal_raw,
            rm.portability_raw,
                CASE
                    WHEN rm.portability_raw ~ '[0-9]+([.][0-9]+)?%'::text THEN (regexp_match(rm.portability_raw, '([0-9]+(?:[.][0-9]+)?)%'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS portability_sort,
            NULL::boolean AS lgbtq_state_protection,
            COALESCE(pp.regional_or_unique_raw, rm.regional_profile_raw, rm.unique_features_raw) AS regional_or_unique_raw,
            rm.critical_deadlines_raw,
            rm.source_verification_raw,
            rm.policy_alert_count_raw,
            rm.program_card_count_raw,
            rm.workflow_count_raw,
            COALESCE(a.alerts, '[]'::jsonb) AS alerts,
            pp.labeled_metrics,
            jsonb_build_object('source', 'state_directory_profile_promotion', 'logical_record_id', b.logical_record_id, 'run_id', b.run_id, 'record_fingerprint', b.record_fingerprint, 'profile_updated_at', b.updated_at, 'alert_sources', COALESCE(a.alert_provenance, '[]'::jsonb)) AS provenance,
            'promoted_profile'::text AS profile_state,
            GREATEST(b.updated_at, rm.metric_updated_at) AS updated_at
           FROM base b
             LEFT JOIN pair_pivot pp USING (jurisdiction_code, logical_record_id)
             LEFT JOIN registry_metrics rm USING (jurisdiction_code)
             LEFT JOIN alerts a USING (jurisdiction_code)
        ), co_sources AS (
         SELECT ( SELECT COALESCE(c.eligibility_summary, c.description) AS "coalesce"
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'resource'::text AND c.organization_name ~~* 'Colorado Department of Health Care Policy and Financing%'::text AND COALESCE(c.eligibility_summary, c.description) IS NOT NULL
                  ORDER BY (length(COALESCE(c.eligibility_summary, c.description))) DESC, c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS medicaid_raw,
            ( SELECT c.description
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'resource'::text AND c.organization_name ~~* 'Colorado Department of Labor and Employment%'::text AND c.description ~~* '%minimum wage%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST, (length(c.description)) DESC
                 LIMIT 1) AS minimum_wage_raw,
            ( SELECT c.eligibility_summary
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'program'::text AND c.section_name = 'pass3_program_card'::text AND c.eligibility_summary ~~* '%week%'::text AND c.eligibility_summary ~~* '%weeks maximum%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS ui_raw,
            ( SELECT c.deadline
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'workflow'::text AND c.section_name = 'pass3_workflow_step'::text AND c.deadline ~~* '%20 days%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS ui_appeal_raw,
            ( SELECT c.eligibility_summary
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'program'::text AND c.section_name = 'pass3_program_card'::text AND c.eligibility_summary ~~* '%family of 3%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS tanf_raw,
            ( SELECT COALESCE(c.name, c.description) AS "coalesce"
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'policy_alert'::text AND c.section_name = 'pass3_policy_alert'::text AND COALESCE(c.name, c.description) ~~* '%3-Year Wage SOL%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST
                 LIMIT 1) AS wage_sol_raw,
            ( SELECT c.description
                   FROM relevant_current_objects c
                  WHERE c.state_code = 'CO'::text AND c.object_class = 'resource'::text AND c.organization_name ~~* 'Colorado Civil Rights Division%'::text AND c.description ~~* '%employment 300 days%'::text
                  ORDER BY c.source_created_at DESC NULLS LAST, (length(c.description)) DESC
                 LIMIT 1) AS civil_rights_sol_raw
        ), colorado AS (
         SELECT 'CO'::text AS jurisdiction_code,
            'Colorado'::text AS jurisdiction_name,
            '08'::text AS fips,
            NULL::text AS population_raw,
            cs.medicaid_raw,
                CASE
                    WHEN lower(COALESCE(cs.medicaid_raw, ''::text)) ~~ '%no coverage gap%'::text OR lower(COALESCE(cs.medicaid_raw, ''::text)) ~~ '%expanded%'::text THEN true
                    ELSE NULL::boolean
                END AS medicaid_expanded,
            cs.minimum_wage_raw,
                CASE
                    WHEN cs.minimum_wage_raw ~ '\$[0-9]+([.][0-9]+)?'::text THEN (regexp_match(cs.minimum_wage_raw, '\$([0-9]+(?:[.][0-9]+)?)'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS minimum_wage_sort,
            cs.ui_raw AS ui_maximum_raw,
                CASE
                    WHEN cs.ui_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(cs.ui_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS ui_maximum_sort,
            cs.ui_raw AS ui_duration_raw,
                CASE
                    WHEN cs.ui_raw ~* '[0-9]+\s+weeks?\s+maximum'::text THEN (regexp_match(cs.ui_raw, '(?i)([0-9]+)\s+weeks?\s+maximum'::text))[1]::integer
                    ELSE NULL::integer
                END AS ui_duration_sort_weeks,
            cs.ui_appeal_raw AS ui_appeal_deadline_raw,
            cs.tanf_raw,
                CASE
                    WHEN cs.tanf_raw ~ '\$[0-9,]+([.][0-9]+)?'::text THEN replace((regexp_match(cs.tanf_raw, '\$([0-9,]+(?:[.][0-9]+)?)'::text))[1], ','::text, ''::text)::numeric
                    ELSE NULL::numeric
                END AS tanf_sort,
            cs.wage_sol_raw,
                CASE
                    WHEN cs.wage_sol_raw ~* '[0-9]+[- ]year'::text THEN (regexp_match(cs.wage_sol_raw, '(?i)([0-9]+)[- ]year'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS wage_sol_sort_years,
            cs.civil_rights_sol_raw,
                CASE
                    WHEN cs.civil_rights_sol_raw ~* 'employment\s+([0-9]+)\s+days'::text THEN (regexp_match(cs.civil_rights_sol_raw, '(?i)employment\s+([0-9]+)\s+days'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS civil_rights_sol_sort_days,
            COALESCE(rm.tribal_coverage_raw, 'Southern Ute Indian Tribe; Ute Mountain Ute Tribe'::text) AS tribal_raw,
            rm.portability_raw,
                CASE
                    WHEN rm.portability_raw ~ '[0-9]+([.][0-9]+)?%'::text THEN (regexp_match(rm.portability_raw, '([0-9]+(?:[.][0-9]+)?)%'::text))[1]::numeric
                    ELSE NULL::numeric
                END AS portability_sort,
            NULL::boolean AS lgbtq_state_protection,
            COALESCE(rm.regional_profile_raw, rm.unique_features_raw) AS regional_or_unique_raw,
            rm.critical_deadlines_raw,
            rm.source_verification_raw,
            rm.policy_alert_count_raw,
            rm.program_card_count_raw,
            rm.workflow_count_raw,
            COALESCE(a.alerts, '[]'::jsonb) AS alerts,
            jsonb_build_object('UI Maximum / Duration', cs.ui_raw, 'UI Appeal Deadline', cs.ui_appeal_raw, 'TANF', cs.tanf_raw, 'Wage SOL', cs.wage_sol_raw, 'Civil Rights Windows', cs.civil_rights_sol_raw) AS labeled_metrics,
            jsonb_build_object('source', 'current_corpus_fallback', 'jurisdiction_code', 'CO', 'alert_sources', COALESCE(a.alert_provenance, '[]'::jsonb), 'note', 'Colorado has no jurisdiction_snapshot promotion row; values are selected from current provenance-bound civic objects and promoted registry metrics.') AS provenance,
            'corpus_fallback'::text AS profile_state,
            rm.metric_updated_at AS updated_at
           FROM co_sources cs
             LEFT JOIN registry_metrics rm ON rm.jurisdiction_code = 'CO'::text
             LEFT JOIN alerts a ON a.jurisdiction_code = 'CO'::text
        ), all_profiles AS (
         SELECT promoted.jurisdiction_code,
            promoted.jurisdiction_name,
            promoted.fips,
            promoted.population_raw,
            promoted.medicaid_raw,
            promoted.medicaid_expanded,
            promoted.minimum_wage_raw,
            promoted.minimum_wage_sort,
            promoted.ui_maximum_raw,
            promoted.ui_maximum_sort,
            promoted.ui_duration_raw,
            promoted.ui_duration_sort_weeks,
            promoted.ui_appeal_deadline_raw,
            promoted.tanf_raw,
            promoted.tanf_sort,
            promoted.wage_sol_raw,
            promoted.wage_sol_sort_years,
            promoted.civil_rights_sol_raw,
            promoted.civil_rights_sol_sort_days,
            promoted.tribal_raw,
            promoted.portability_raw,
            promoted.portability_sort,
            promoted.lgbtq_state_protection,
            promoted.regional_or_unique_raw,
            promoted.critical_deadlines_raw,
            promoted.source_verification_raw,
            promoted.policy_alert_count_raw,
            promoted.program_card_count_raw,
            promoted.workflow_count_raw,
            promoted.alerts,
            promoted.labeled_metrics,
            promoted.provenance,
            promoted.profile_state,
            promoted.updated_at
           FROM promoted
          WHERE promoted.jurisdiction_code <> 'CO'::text
        UNION ALL
         SELECT colorado.jurisdiction_code,
            colorado.jurisdiction_name,
            colorado.fips,
            colorado.population_raw,
            colorado.medicaid_raw,
            colorado.medicaid_expanded,
            colorado.minimum_wage_raw,
            colorado.minimum_wage_sort,
            colorado.ui_maximum_raw,
            colorado.ui_maximum_sort,
            colorado.ui_duration_raw,
            colorado.ui_duration_sort_weeks,
            colorado.ui_appeal_deadline_raw,
            colorado.tanf_raw,
            colorado.tanf_sort,
            colorado.wage_sol_raw,
            colorado.wage_sol_sort_years,
            colorado.civil_rights_sol_raw,
            colorado.civil_rights_sol_sort_days,
            colorado.tribal_raw,
            colorado.portability_raw,
            colorado.portability_sort,
            colorado.lgbtq_state_protection,
            colorado.regional_or_unique_raw,
            colorado.critical_deadlines_raw,
            colorado.source_verification_raw,
            colorado.policy_alert_count_raw,
            colorado.program_card_count_raw,
            colorado.workflow_count_raw,
            colorado.alerts,
            colorado.labeled_metrics,
            colorado.provenance,
            colorado.profile_state,
            colorado.updated_at
           FROM colorado
        )
 SELECT jurisdiction_code,
    jurisdiction_name,
    fips,
    population_raw,
    medicaid_raw,
    medicaid_expanded,
    minimum_wage_raw,
    minimum_wage_sort,
    ui_maximum_raw,
    ui_maximum_sort,
    ui_duration_raw,
    ui_duration_sort_weeks,
    ui_appeal_deadline_raw,
    tanf_raw,
    tanf_sort,
    wage_sol_raw,
    wage_sol_sort_years,
    civil_rights_sol_raw,
    civil_rights_sol_sort_days,
    tribal_raw,
    portability_raw,
    portability_sort,
    lgbtq_state_protection,
    regional_or_unique_raw,
    critical_deadlines_raw,
    source_verification_raw,
    policy_alert_count_raw,
    program_card_count_raw,
    workflow_count_raw,
    alerts,
    labeled_metrics,
    provenance,
    profile_state,
    updated_at,
        CASE
            WHEN jurisdiction_code = 'CO'::text THEN 'source_bound_fallback'::text
            WHEN medicaid_raw IS NULL AND minimum_wage_raw IS NULL AND population_raw IS NULL THEN 'insufficient'::text
            ELSE 'source_bound'::text
        END AS data_state
   FROM all_profiles
), old_only AS (SELECT * FROM original EXCEPT ALL SELECT * FROM candidate),
new_only AS (SELECT * FROM candidate EXCEPT ALL SELECT * FROM original)
SELECT (SELECT count(*) FROM original) AS original_rows,
       (SELECT count(*) FROM candidate) AS candidate_rows,
       (SELECT count(*) FROM old_only) AS old_only,
       (SELECT count(*) FROM new_only) AS new_only,
       (SELECT count(*) FROM original) > 0 AND NOT EXISTS (SELECT 1 FROM old_only) AND NOT EXISTS (SELECT 1 FROM new_only) AS equivalence_pass
\gset
\echo original_rows=:original_rows candidate_rows=:candidate_rows old_only=:old_only new_only=:new_only
\if :equivalence_pass
\echo VIEWFINDER_NONEMPTY_EQUIVALENCE=PASS
\else
\echo VIEWFINDER_NONEMPTY_EQUIVALENCE=FAIL
SELECT 1/0;
\endif
ROLLBACK;
