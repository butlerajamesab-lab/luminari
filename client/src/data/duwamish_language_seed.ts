import type { language_preservation_layer } from "@/types/language_preservation_layer";

export const duwamish_language_seed: language_preservation_layer = {
  tribe_id: "duwamish",
  language_name: "tʷəlšucid",
  language_common_name: "Lushootseed",
  language_iso_code: "lut",
  vitality_status: "revitalization_active",

  program: {
    program_name: "Duwamish Language Program",
    established_year: 2002,
    status: "revitalization_active",
    new_speakers_goal: "Create new speakers by incorporating language into the Longhouse",
    program_home: "Duwamish Longhouse and Cultural Center, 4705 W Marginal Way SW, Seattle, WA 98106",
  },

  self_identifier_entry: {
    entry_id: "lushootseed_self_name_001",
    tribe_id: "duwamish",
    language_name: "tʷəlšucid",
    language_common_name: "Lushootseed",
    language_iso_code: "lut",
    script_direction: "ltr",
    entry_type: "self_identifier",
    original_text: "dxʷdəwʔabš",
    english_gloss: "People of the Inside",
    display_restriction: "public",
    source_url: "https://www.duwamishtribe.org",
    authored_by: "tribe",
    cast_date: "2026-05-30",
    immutable: true,
    deletion_policy: "never",
    override_policy: "tribe_only",
    verified_by_tribe: false,
    notes: "This is the tribe's name for themselves. It precedes and supersedes all anglicized naming in every render.",
  },

  entries: [
    {
      entry_id: "lushootseed_chief_siahl_001",
      tribe_id: "duwamish",
      language_name: "tʷəlšucid",
      language_common_name: "Lushootseed",
      language_iso_code: "lut",
      script_direction: "ltr",
      entry_type: "personal_name",
      original_text: "Si'ahl",
      english_gloss: "Chief Si'ahl — anglicized as 'Seattle'",
      display_restriction: "public",
      source_url: "https://www.duwamishtribe.org/chief-siahl",
      authored_by: "tribe",
      cast_date: "2026-05-30",
      immutable: true,
      deletion_policy: "never",
      override_policy: "tribe_only",
      verified_by_tribe: false,
    },
  ],

  place_names: [],

  meta: {
    layer_purpose: "permanent_language_preservation",
    write_authority: "tribe_only",
    immutable: true,
    deletion_policy: "never",
    schema_convention: "snake_case",
    created_date: "2026-05-30",
    last_updated: "2026-12-22",
    stewarded_by: "tribe_only",
    recovered_thread_unverified: true,
  },
};
