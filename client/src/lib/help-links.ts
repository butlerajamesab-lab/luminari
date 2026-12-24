/**
 * The Welcome help links that have no checked step list yet. Each opens one
 * thing to do first and real offices to reach. The records come from the guide
 * library, which read every contact and time limit at its source.
 */
import records from "@/data/help-links.json";
import { find_help_path } from "@shared/find-help";

export interface HelpOffice {
  name: string;
  /** One number, or a sentence that holds several. */
  phone?: string;
  web?: string;
  what_they_do?: string;
  /** The part of the state this office covers, when it isn't all of it. */
  serves?: string;
  hours?: string;
  /** Shown until closed_until, the day the office opens again. */
  closed_note?: string;
  closed_until?: string;
  source: string;
  read_on?: string;
}

export interface HelpLink {
  label: string;
  notice: string;
  do_first: string;
  contacts: string[];
  state_offices: string[];
  deadlines: Array<{ text: string; label: string; source: string }>;
  not_confirmed: string[];
}

export const HELP_LINKS_CHECKED_ON: string = records.checked_on;
export const HELP_LINKS: Readonly<Record<string, HelpLink>> = records.links;
export const HELP_CONTACTS: Readonly<Record<string, HelpOffice>> = records.contacts;
export const STATE_OFFICES: Readonly<Record<string, Partial<Record<string, HelpOffice[]>>>> = records.state_offices;

export const STATE_OFFICE_NAMES: Readonly<Record<string, string>> = {
  legal_aid: "legal aid office",
  insurance_department: "insurance department",
  adult_protective_services: "Adult Protective Services number",
  long_term_care_ombudsman: "long-term care ombudsman",
  state_labor_office: "labor office",
  workers_compensation: "workers' compensation office",
  child_support: "child support office",
  disability_rights_office: "disability rights office",
  child_abuse_report: "child abuse report line",
};

export function find_help_link(situation: string): HelpLink | null {
  return Object.hasOwn(HELP_LINKS, situation) ? HELP_LINKS[situation] : null;
}

/** Where a Welcome help link opens: checked steps, then real offices, then the intake. */
export function welcome_link_path(situation: string): string {
  return find_help_path(situation)
    ?? (find_help_link(situation) ? `/help/${situation}` : `/intake?situation=${situation}`);
}

/** The topic's own page of offices, opened on the case's state, or null when it has none. */
export function topic_help(topic: string | null, state_code: string | null): { href: string; label: string } | null {
  const help = topic && !find_help_path(topic) ? find_help_link(topic) : null;
  return help && { href: `/help/${topic}${state_code ? `?state=${state_code}` : ""}`, label: help.label };
}

/** The office's closure notice, until the day it opens again. */
export function closed_note(office: HelpOffice, today: string): string | null {
  return office.closed_note && office.closed_until && today < office.closed_until ? office.closed_note : null;
}
