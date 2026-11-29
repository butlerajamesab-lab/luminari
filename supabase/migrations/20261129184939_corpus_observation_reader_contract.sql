-- Additive phase 1 only: prepare the observation reader contract. The manifest
-- writer is deliberately unchanged until all consumers are deployed and verified.
-- Supabase CLI generated identity 20261129184939.
DO $baseline$
BEGIN
  IF md5(pg_get_functiondef('public.sync_luminari_corpus_source_manifest_v2()'::regprocedure))
     <> '0957f39fd538cc287fe90632a0d1e3d3' THEN
    RAISE EXCEPTION 'Manifest observation reader baseline drift';
  END IF;
END
$baseline$;
-- Record physical membership once per successful scan, rather than changing
-- all manifest rows merely to refresh a timestamp. All artifact changes remain
-- in the authoritative manifest. Preserve receipt membership and time together.
-- Store an identical membership only once. The observation ledger is append-only
-- and contains a timestamp and hash, not a fresh copy of every artifact key.
CREATE TABLE public.luminari_corpus_manifest_membership_v1 (
  membership_hash text PRIMARY KEY CHECK (membership_hash ~ '^[0-9a-f]{64}$'),
  physical_artifact_keys text[] NOT NULL,
  CHECK (array_position(physical_artifact_keys, NULL) IS NULL),
  CHECK (membership_hash = encode(sha256(convert_to(to_jsonb(physical_artifact_keys)::text,'UTF8')),'hex'))
);
CREATE TABLE public.luminari_corpus_manifest_observation_v1 (
  observation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  observed_at timestamptz NOT NULL,
  membership_hash text NOT NULL REFERENCES public.luminari_corpus_manifest_membership_v1(membership_hash)
);
ALTER TABLE public.luminari_corpus_manifest_membership_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.luminari_corpus_manifest_observation_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.luminari_corpus_manifest_membership_v1 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.luminari_corpus_manifest_observation_v1 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.luminari_corpus_manifest_membership_v1,public.luminari_corpus_manifest_observation_v1 TO service_role;
CREATE POLICY manifest_membership_service_read ON public.luminari_corpus_manifest_membership_v1
  FOR SELECT TO service_role USING (true);
CREATE POLICY manifest_observation_service_read ON public.luminari_corpus_manifest_observation_v1
  FOR SELECT TO service_role USING (true);
CREATE INDEX manifest_membership_keys_idx ON public.luminari_corpus_manifest_membership_v1
  USING gin (physical_artifact_keys);
CREATE INDEX manifest_observation_membership_time_idx ON public.luminari_corpus_manifest_observation_v1
  (membership_hash, observed_at DESC);

CREATE FUNCTION public.luminari_corpus_effective_observed_at_v1(p_artifact_key text,p_row_observed_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $observed$
  SELECT greatest(p_row_observed_at, (
    SELECT max(latest.observed_at)
    FROM public.luminari_corpus_manifest_membership_v1 m
    CROSS JOIN LATERAL (
      SELECT o.observed_at FROM public.luminari_corpus_manifest_observation_v1 o
      WHERE o.membership_hash=m.membership_hash
      ORDER BY o.observed_at DESC LIMIT 1
    ) latest
    WHERE m.physical_artifact_keys @> ARRAY[p_artifact_key]
  ));
$observed$;
REVOKE ALL ON FUNCTION public.luminari_corpus_effective_observed_at_v1(text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.luminari_corpus_effective_observed_at_v1(text,timestamptz) TO service_role;

