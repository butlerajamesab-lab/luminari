type source_artifact = {
  bucket_id?: string | null;
  object_name?: string | null;
  bucket_public?: boolean | null;
  object_present?: boolean;
  storage_state?: string | null;
  storage_updated_at?: string | Date | null;
  object_updated_at?: string | Date | null;
  storage_version_matches?: boolean | null;
  content_sha256?: string | null;
};

/** The one private bucket whose files a signed-in person may open, by a short-lived link. */
export const REGISTRY_SOURCE_BUCKET = "State Enriched Registry bucket";

/** Files about Native Nations stay closed until each Nation has agreed to how it is shown. */
export function is_held_source(object_name: string | null | undefined): boolean {
  return /tribe|tribal/i.test(object_name ?? "");
}

/** Only a source already attached to the current catalog row reaches here.
 * Public URLs grant no new access. A private object never receives a URL here:
 * a registry file only reports that one can be asked for, after sign-in, and
 * case documents and every other private bucket stay restricted.
 */
export function resource_source_access(
  artifact: source_artifact | undefined,
  project_url: string | undefined,
  expected_sha256?: string | null,
) {
  const unavailable = (status: string) => ({ status, url: null });
  if (!artifact) return unavailable("source_not_registered");
  const by_signed_link =
    artifact.bucket_public === false &&
    artifact.bucket_id === REGISTRY_SOURCE_BUCKET &&
    !is_held_source(artifact.object_name);
  if (artifact.bucket_public !== true && !by_signed_link)
    return unavailable("source_access_restricted");
  if (!artifact.object_present || artifact.storage_state !== "active")
    return unavailable("source_object_unavailable");
  if (!expected_sha256 || artifact.content_sha256 !== expected_sha256)
    return unavailable("source_version_unresolved");
  const observed =
    artifact.storage_updated_at &&
    new Date(artifact.storage_updated_at).getTime();
  const current =
    artifact.object_updated_at &&
    new Date(artifact.object_updated_at).getTime();
  // PostgreSQL compares its full timestamp precision before node-postgres/Date
  // can round it to milliseconds. This is an observation check, not a fresh
  // hash of downloaded source bytes.
  if (
    artifact.storage_version_matches !== true ||
    !observed ||
    !current ||
    observed !== current
  )
    return unavailable("source_version_unresolved");
  if (!project_url || !artifact.bucket_id || !artifact.object_name)
    return unavailable("source_url_unavailable");
  try {
    const base = new URL(project_url);
    if (base.protocol !== "https:" || base.username || base.password)
      return unavailable("source_url_unavailable");
    const segments = [artifact.bucket_id, ...artifact.object_name.split("/")];
    if (
      segments.some(
        (segment) => !segment || segment === "." || segment === "..",
      )
    )
      return unavailable("source_url_unavailable");
    if (by_signed_link) return unavailable("private_source_available");
    const url = new URL(
      `/storage/v1/object/public/${segments.map(encodeURIComponent).join("/")}`,
      base.origin,
    );
    return { status: "public_source_available", url: url.href };
  } catch {
    return unavailable("source_url_unavailable");
  }
}
