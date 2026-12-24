/**
 * Contacts for registry entries whose own source row gives none.
 *
 * The replacements in corpus-source-corrections.ts can only change wording that
 * is already there. These entries reach a person with no number at all, so the
 * import sets one, taken from the service's own page. Where that page couldn't
 * be opened, the entry says so and points to a line that answers.
 */
type entry_with_contacts = {
  source_locator?: string;
  name?: string | null;
  organization_name?: string | null;
  phone?: string | null;
  website_url?: string | null;
  apply_notes?: string | null;
  description?: string | null;
  payload: Record<string, unknown>;
};

type entry_contact = {
  id: string;
  authority: string;
  // The entry's own title, on the sheets that list programs and offices.
  titles?: ReadonlyArray<string>;
  matches?: (artifact_key: string, entry: entry_with_contacts) => boolean;
  // Null means the service takes no calls.
  phone: string | null;
  website_url: string;
  apply_notes: string;
};

const LISTING_SHEETS = /^xlsx:(program_master|benefits_program_master|substrate_az_program|resource_master):/;
const MORE_CRISIS_LINES = "More crisis lines: https://lighthouse.columbiacitycustomllc.com/mental-health, under Crisis Resources.";
const DOMESTIC_VIOLENCE_HOTLINE = "National Domestic Violence Hotline, any hour: 800-799-7233.";

const opened_page = (url: string) => `${url}, opened December 24, 2026`;

const CONFIRMED_CONTACTS: ReadonlyArray<entry_contact> = [
  {
    id: "988-lifeline-contact",
    authority: opened_page("https://988lifeline.org/"),
    titles: ["988 Suicide & Crisis Lifeline"],
    phone: "988",
    website_url: "https://988lifeline.org/",
    apply_notes: "Call or text 988, any hour, or chat at 988lifeline.org. Free and confidential.",
  },
  {
    id: "988-and-crisis-text-line-contact",
    authority: `${opened_page("https://988lifeline.org/")}; ${opened_page("https://www.crisistextline.org/")}`,
    titles: ["Crisis Text Line / 988 Lifeline"],
    phone: "988",
    website_url: "https://988lifeline.org/",
    apply_notes: "Call or text 988, or text HOME to 741741. Both answer any hour.",
  },
  {
    id: "crisis-text-line-contact",
    authority: opened_page("https://www.crisistextline.org/"),
    titles: ["Crisis Text Line"],
    phone: null,
    website_url: "https://www.crisistextline.org/",
    apply_notes: "Text HOME to 741741, any hour. For Spanish, text HOLA. This service takes texts, not calls.",
  },
  {
    id: "domestic-violence-hotline-contact",
    authority: opened_page("https://www.thehotline.org/"),
    titles: ["National Domestic Violence Hotline"],
    phone: "800-799-7233",
    website_url: "https://www.thehotline.org/",
    apply_notes: "Call 800-799-7233, any hour, or text START to 88788. In immediate danger, call 911.",
  },
  {
    id: "stronghearts-contact",
    authority: opened_page("https://strongheartshelpline.org/"),
    titles: ["StrongHearts Native Helpline", "StrongHearts Native Helpline (national)", "StrongHearts Native Helpline (DV)"],
    phone: "844-762-8483",
    website_url: "https://strongheartshelpline.org/",
    apply_notes: "Native Americans and Alaska Natives: call 844-762-8483, any hour, or text START to the same number.",
  },
  {
    id: "human-trafficking-hotline-contact",
    authority: opened_page("https://humantraffickinghotline.org/en"),
    titles: ["National Human Trafficking Hotline"],
    phone: "888-373-7888",
    website_url: "https://humantraffickinghotline.org/en",
    apply_notes: "Call 888-373-7888, any hour, or text 233733.",
  },
  {
    id: "trevor-project-contact",
    authority: opened_page("https://www.thetrevorproject.org/get-help/"),
    titles: ["Trevor Project (crisis intervention, youth)"],
    phone: "866-488-7386",
    website_url: "https://www.thetrevorproject.org/get-help/",
    apply_notes: "LGBTQ+ young people: call 866-488-7386, any hour, or text START to 678-678.",
  },
  {
    id: "lgbtq-crisis-services-contact",
    authority: `${opened_page("https://www.thetrevorproject.org/get-help/")}; ${opened_page("https://translifeline.org/hotline/")}`,
    titles: ["LGBTQ+ Crisis Services (Trevor Project, etc.)"],
    phone: "866-488-7386",
    website_url: "https://www.thetrevorproject.org/get-help/",
    apply_notes: "The Trevor Project, for LGBTQ+ young people: call 866-488-7386, any hour, or text START to 678-678. Trans Lifeline: 877-565-8860, Monday to Friday, 10 AM to 6 PM Pacific.",
  },
  {
    id: "trans-lifeline-contact",
    authority: opened_page("https://translifeline.org/hotline/"),
    titles: ["Trans Lifeline"],
    phone: "877-565-8860",
    website_url: "https://translifeline.org/hotline/",
    apply_notes: "Call 877-565-8860, Monday to Friday, 10 AM to 6 PM Pacific. For Spanish, press 2. If it is closed, call or text 988.",
  },
  {
    id: "connecticut-human-rights-commission-contact",
    authority: opened_page("https://portal.ct.gov/chro/file-complaint"),
    // The Word file's entries carry no title of their own, so they are known by
    // the law their description names.
    matches: (artifact_key, { description, payload }) =>
      (payload.row as Record<string, unknown> | undefined)?.org_code === "CT-CHRO"
      || (artifact_key.includes("luminari-CONNECTICUT-RESOURCE-DIRECTORY-2026")
        && Boolean(description?.includes("Human Rights and Opportunities Act (Chapter 814c)"))),
    phone: "860-541-3400",
    website_url: "https://portal.ct.gov/chro/file-complaint",
    apply_notes: "CHRO: 860-541-3400, or 800-477-5737 toll free in Connecticut. Housing cases, statewide: 860-541-3403. For other cases, find the office for the town where it happened: https://portal.ct.gov/chro/about-us/find-your-office. File a notarized complaint within 300 days of the discriminatory act. Contacting CHRO, sending its online form or meeting its intake officer does not count as filing. For housing, an older CHRO leaflet still online says 180 days, so file before day 180 if you can, and still file after it. Source: portal.ct.gov/chro, read December 24, 2026.",
  },
];

const UNCONFIRMED_CONTACTS: ReadonlyArray<{ apply_notes: string; titles: ReadonlyArray<string> }> = [
  {
    apply_notes: `We have not confirmed the phone number on RAINN's own page. In danger now, call 911. ${MORE_CRISIS_LINES}`,
    titles: ["RAINN (Rape, Abuse & Incest National Network)"],
  },
  {
    apply_notes: `No single phone number covers this. In danger now, call 911. ${DOMESTIC_VIOLENCE_HOTLINE} ${MORE_CRISIS_LINES}`,
    titles: [
      "FVPSA (Family Violence Prevention & Services Act) shelters",
      "Emergency Shelter (winter, disaster, DV)",
      "Domestic violence legal advocates",
    ],
  },
  {
    apply_notes: `We have not confirmed a phone number for this place. In a crisis now, call or text 988, any hour. In danger, call 911. ${MORE_CRISIS_LINES}`,
    titles: ["Crisis Response Network (Maricopa — 24/7 crisis)", "Pima County One-Stop Crisis Center (24/7)"],
  },
  {
    apply_notes: `We have not confirmed a phone number for this place. In danger now, call 911. ${MORE_CRISIS_LINES}`,
    titles: ["Southern Arizona Center Against Sexual Assault (SACASA)"],
  },
  {
    apply_notes: `We have not confirmed a phone number for this place. In danger now, call 911. ${DOMESTIC_VIOLENCE_HOTLINE} ${MORE_CRISIS_LINES}`,
    titles: [
      "AZ Coalition to End Sexual and Domestic Violence — housing nav",
      "AZ Coalition Against DV (ACESDV)",
      "AZ Coalition to End Sexual and DV (merged org)",
      "AZ Domestic Violence Legal Assistance Project (DVLAP)",
      "Sojourner Center (Phoenix — largest DV shelter in US)",
      "UMOM New Day Centers (Phoenix — DV families)",
      "New Life Center (Goodyear / West Valley)",
      "Faith House (Chandler / East Valley)",
      "Avenida de la Paz (Latino community DV, Phoenix)",
      "Valley of the Sun YMCA — DV safe house network",
      "AZ Latino Resource Organization (LARO — DV + immigration)",
      "Community Legal Services (CLS AZ) — DV legal (Phoenix)",
      "Emerge! Center Against Domestic Abuse (Tucson)",
      "CODAC (Pima County — DV + behavioral health)",
      "Southern Arizona Legal Aid (SALA) — DV legal (Tucson)",
      "Southern Arizona Legal Aid (SALA) — tribal DV legal",
      "Pima County ONE (emergency DV services)",
      "Navajo Nation Special Investigator / DV programs",
      "Gila River — DV Program",
      "Tohono O'odham — DV services (Sells)",
      "Maine Coalition to End Domestic Violence (MCEDV)",
      "NYC Mayor's Office to Combat Domestic Violence (OCDV)",
      "Oregon Coalition Against Domestic and Sexual Violence (OCADSV)",
      "DC Coalition Against Domestic Violence (DCCADV)",
    ],
  },
];

const text_or_null = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

// A row number or page count left in a phone column is not a phone.
const is_callable = (phone: string | null | undefined): boolean =>
  Boolean(phone && (phone.replace(/\D/g, "").length >= 10 || /^\D*(211|311|911|988)\D*$/.test(phone)));

const same_apostrophe = (value: string) => value.replaceAll("’", "'");

export function apply_entry_contacts<T extends entry_with_contacts>(artifact_key: string, entry: T): T {
  const row = entry.payload.row as Record<string, unknown> | undefined;
  const own_title = LISTING_SHEETS.test(entry.source_locator ?? "")
    ? text_or_null(row?.program_name) ?? text_or_null(row?.name) ?? text_or_null(row?.organization_name)
    : null;
  const has_title = (titles?: ReadonlyArray<string>) =>
    own_title !== null && Boolean(titles?.includes(same_apostrophe(own_title)));

  const confirmed = CONFIRMED_CONTACTS.find(({ titles, matches }) =>
    has_title(titles) || Boolean(matches?.(artifact_key, entry)));
  const unconfirmed = is_callable(entry.phone)
    ? undefined
    : UNCONFIRMED_CONTACTS.find(({ titles }) => has_title(titles));
  if (!confirmed && !unconfirmed) return entry;

  const output: T = { ...entry };
  if (own_title) {
    // These sheets are read with the program's id as its name.
    if (entry.organization_name === entry.name) output.organization_name = own_title;
    output.name = own_title;
  }
  let note: { id: string; authority: string };
  if (confirmed) {
    output.phone = confirmed.phone;
    output.website_url = confirmed.website_url;
    output.apply_notes = confirmed.apply_notes;
    note = { id: confirmed.id, authority: confirmed.authority };
  } else {
    const own_words = text_or_null(row?.apply_notes_raw);
    output.phone = null;
    output.apply_notes = own_words
      ? `${unconfirmed!.apply_notes} Our record says: ${own_words}`
      : unconfirmed!.apply_notes;
    note = { id: "crisis-contact-not-confirmed", authority: "The service's own page has not been opened, so no number is given." };
  }
  const earlier = Array.isArray(entry.payload.source_corrections) ? entry.payload.source_corrections : [];
  output.payload = { ...entry.payload, source_corrections: [...earlier, note] };
  return output;
}
