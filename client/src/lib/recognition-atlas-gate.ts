/** Shapes and wording for the admin view of the tribal council gate. */
export const RECOGNITION_ATLAS_GATE_PATH = "/recognition-atlas/council-review";

export type gate_field = {
  field_id: number | string;
  section_key: string;
  field_key: string;
  value_text: string;
  language_tag: string | null;
  source_posture: string;
  citation_url: string | null;
  citation_title: string | null;
  display_order: number;
  field_state: string;
};

export type gate_section = {
  section_key: string;
  title: string;
  display_order: number;
  lock_status: string;
  public_display_permitted: boolean;
  removed_by_council: boolean;
};

export type gate_page = {
  layout: { nation_key: string; nation_name: string; display_name: string | null; website_url: string | null };
  sections: gate_section[];
  fields: gate_field[];
};

export type gate_nation = {
  nation_key: string;
  nation_name: string;
  field_count: number | string;
  public_sections: number | string;
};

export function recognition_atlas_gate_nation_path(nation_key: string): string {
  return `${RECOGNITION_ATLAS_GATE_PATH}/${encodeURIComponent(nation_key)}`;
}

/** The router hands over the address part still escaped (self%3Achinook). */
export function read_nation_key(route_part: string): string {
  try {
    return decodeURIComponent(route_part);
  } catch {
    return route_part;
  }
}

/** Sections in their stored order. One a council removed is left out, with its fields. */
export function group_gate_fields(sections: gate_section[], fields: gate_field[]) {
  return sections
    .filter((section) => !section.removed_by_council)
    .sort((a, b) => a.display_order - b.display_order)
    .map((section) => ({
      section,
      fields: fields
        .filter((field) => field.section_key === section.section_key)
        .sort((a, b) => a.display_order - b.display_order),
    }));
}

const FIELD_STATE_LABELS: Record<string, string> = {
  pending_review: "Waiting for the council's review.",
  confirmed: "Confirmed by the council.",
  restricted: "Restricted by the council.",
  rejected: "Rejected by the council.",
};

export function field_state_label(field_state: string): string {
  return FIELD_STATE_LABELS[field_state] ?? field_state.replace(/_/g, " ");
}

const LOCK_LABELS: Record<string, string> = {
  locked_pending_tribe_review: "Locked until the council reviews it.",
  locked_tribe_requested: "Locked at the council's request.",
  unlocked_tribe_approved: "Unlocked by the council.",
  partial_unlock: "Partly unlocked by the council.",
};

export function section_lock_label(section: Pick<gate_section, "lock_status" | "public_display_permitted">): string {
  const lock = LOCK_LABELS[section.lock_status] ?? section.lock_status.replace(/_/g, " ");
  return `${lock} ${section.public_display_permitted ? "Public." : "Not public."}`;
}

/** Only web links become links; anything else stored as a citation is not clickable. */
export function safe_citation_url(value: string | null): string | null {
  return value && /^https?:\/\//i.test(value) ? value : null;
}
