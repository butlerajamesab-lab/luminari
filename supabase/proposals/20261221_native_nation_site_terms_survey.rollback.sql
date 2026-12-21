-- Undoes 20261221_native_nation_site_terms_survey.proposal.sql.
-- Removes only the survey results; no stored page or registry row is touched.
drop table if exists public.native_nation_site_terms_survey_v1;
