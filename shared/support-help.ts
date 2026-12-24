/** One place a person can call or open. */
export interface SupportEntry {
  id: number;
  name: string;
  about: string | null;
  who_for: string | null;
  how_to_apply: string | null;
  phone: string | null;
  website: string | null;
  email: string | null;
  /** The place it serves, when that isn't clear from the heading it is under. */
  place: string | null;
}

export interface SupportGroup {
  label: string;
  entries: SupportEntry[];
}

export interface SupportHelp {
  topic: string | null;
  /** False when we hold no kinds of help for this topic. */
  topic_known: boolean;
  state: { code: string; name: string } | null;
  /** Offices that take this complaint, the nationwide one and the state's own together. */
  start_with: SupportGroup[];
  state_help: SupportGroup[];
  federal_help: SupportGroup[];
  /** Kinds of help this topic needs that we have no entry for in this state. */
  nothing_for: string[];
  /** Kinds with an office on file whose number isn't confirmed, so it isn't shown. */
  unconfirmed_for: string[];
  find_help_path: string;
}
