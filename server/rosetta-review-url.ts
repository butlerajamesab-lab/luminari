// rosetta.columbiacitycustomllc.com shares the Lighthouse sign-in cookie
// domain, so links opened from Lighthouse arrive signed in (login plan step 4).
const ROSETTA_STANDALONE_URL = "https://rosetta.columbiacitycustomllc.com";

export function get_rosetta_review_base_url(): string {
  const url = new URL(process.env.ROSETTA_REVIEW_BASE_URL?.trim() || ROSETTA_STANDALONE_URL);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("invalid_rosetta_review_base_url");
  }
  return url.origin;
}

/**
 * Headers for Lighthouse's own server reading Rosetta's live-rule routes.
 * With Rosetta's sign-in gate on, those reads need the shared key
 * ROSETTA_LIGHTHOUSE_READ_TOKEN (set on both services); without it the
 * request is sent as before.
 */
export function rosetta_server_read_headers(): Record<string, string> {
  const token = process.env.ROSETTA_LIGHTHOUSE_READ_TOKEN?.trim() ?? "";
  return token.length >= 32
    ? { accept: "application/json", "x-rosetta-read-token": token }
    : { accept: "application/json" };
}
