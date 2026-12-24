/**
 * Tables and views anyone may read with their own key, each with why it is public
 * reference and who named it. A migration that opens anything else fails its check:
 * see server/open-read-rules.ts.
 *
 * Before adding one, look at every column. Nothing here may hold something a person
 * typed, a case, a message, an invitation, a name or address of a private person, or
 * a record of what somebody did.
 */
export const PUBLIC_REFERENCE_TABLES: Readonly<Record<string, string>> = {};
