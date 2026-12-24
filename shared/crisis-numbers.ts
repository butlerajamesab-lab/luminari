/**
 * The one list of crisis numbers, for Benefits, Mental Health and the "Did you know" tips.
 *
 * They are part of the page itself, so they show even when a search, the server or the
 * directory behind it fails. Each one was read on the service's own page: `source` is
 * that page and `checked_on` is the date of the copy that was read. Never add a number
 * from memory or from a search result. If it can't be read at its source, leave it out.
 */
export interface CrisisLink {
  /** What the person taps, with the number or keyword written out. */
  label: string;
  /** tel:, sms: or https: */
  href: string;
}

export interface CrisisNumber {
  id: string;
  name: string;
  who_it_helps: string;
  /** As the service states them. Left out when its page doesn't say. */
  hours?: string;
  call?: CrisisLink;
  text?: CrisisLink;
  chat?: CrisisLink;
  /** Lines for deaf and hard of hearing callers. */
  other?: CrisisLink;
  source: string;
  checked_on: string;
}

export const CRISIS_NUMBERS: readonly CrisisNumber[] = [
  {
    id: "lifeline_988",
    name: "988 Suicide and Crisis Lifeline",
    who_it_helps: "Anyone thinking about suicide, in emotional distress, or worried about someone else.",
    hours: "24 hours a day, every day",
    call: { label: "Call 988", href: "tel:988" },
    text: { label: "Text 988", href: "sms:988" },
    chat: { label: "Chat online", href: "https://chat.988lifeline.org/" },
    source: "https://988lifeline.org/",
    checked_on: "2026-12-24",
  },
  {
    id: "veterans_crisis_line",
    name: "Veterans Crisis Line",
    who_it_helps: "Veterans, service members, and the people who care about them.",
    hours: "24 hours a day, every day",
    call: { label: "Call 988, then press 1", href: "tel:988" },
    text: { label: "Text 838255", href: "sms:838255" },
    chat: { label: "Chat online", href: "https://www.veteranscrisisline.net/get-help-now/chat/" },
    source: "https://www.veteranscrisisline.net/",
    checked_on: "2026-12-23",
  },
  {
    id: "crisis_text_line",
    name: "Crisis Text Line",
    who_it_helps: "Anyone in a crisis who would rather text than talk. For Spanish, text HOLA.",
    hours: "24 hours a day, every day",
    text: { label: "Text HOME to 741741", href: "sms:741741?&body=HOME" },
    chat: { label: "Chat online", href: "https://connect.crisistextline.org/chat" },
    source: "https://www.crisistextline.org",
    checked_on: "2026-12-24",
  },
  {
    id: "dv_hotline",
    name: "National Domestic Violence Hotline",
    who_it_helps: "Anyone being hurt, threatened or controlled by a partner.",
    hours: "24 hours a day, every day",
    call: { label: "Call 800-799-7233", href: "tel:+18007997233" },
    text: { label: "Text START to 88788", href: "sms:88788?&body=START" },
    chat: { label: "Chat on their website", href: "https://www.thehotline.org/" },
    other: { label: "Deaf video phone: 855-812-1001", href: "tel:+18558121001" },
    source: "https://www.thehotline.org/",
    checked_on: "2026-12-24",
  },
  {
    id: "rainn",
    name: "RAINN National Sexual Assault Hotline",
    who_it_helps: "Anyone who has been sexually assaulted or abused, now or in the past.",
    hours: "24 hours a day, every day, in English and Spanish",
    call: { label: "Call 800-656-4673", href: "tel:+18006564673" },
    text: { label: "Text HOPE to 64673", href: "sms:64673?&body=HOPE" },
    chat: { label: "Chat online", href: "https://rainn.org/hotline" },
    source: "https://rainn.org/",
    checked_on: "2026-12-23",
  },
  {
    id: "strong_hearts",
    name: "StrongHearts Native Helpline",
    who_it_helps: "Native Americans and Alaska Natives facing domestic or sexual violence.",
    hours: "24 hours a day, every day",
    call: { label: "Call 844-762-8483", href: "tel:+18447628483" },
    text: { label: "Text START to 844-762-8483", href: "sms:+18447628483?&body=START" },
    chat: { label: "Chat on their website", href: "https://strongheartshelpline.org/" },
    source: "https://strongheartshelpline.org/",
    checked_on: "2026-12-23",
  },
  {
    id: "childhelp",
    name: "Childhelp National Child Abuse Hotline",
    who_it_helps: "Children being hurt, and anyone worried about a child. They don't take the official report; your state's child protection office does.",
    call: { label: "Call 800-422-4453", href: "tel:+18004224453" },
    text: { label: "Text GO to 800-422-4453", href: "sms:+18004224453?&body=GO" },
    chat: { label: "Chat on their website", href: "https://www.childhelphotline.org/" },
    source: "https://www.childhelphotline.org/",
    checked_on: "2026-12-23",
  },
  {
    id: "missing_children",
    name: "National Center for Missing and Exploited Children",
    who_it_helps: "Families of a missing child, and anyone with information about one.",
    hours: "24 hours a day",
    call: { label: "Call 800-843-5678", href: "tel:+18008435678" },
    source: "https://www.missingkids.org/",
    checked_on: "2026-12-23",
  },
  {
    id: "trafficking",
    name: "National Human Trafficking Hotline",
    who_it_helps: "Anyone being forced or tricked into work or sex, and anyone who sees it happening.",
    hours: "24 hours a day, every day by phone. Online chat is sometimes closed.",
    call: { label: "Call 888-373-7888", href: "tel:+18883737888" },
    text: { label: "Text 233733", href: "sms:233733" },
    chat: { label: "Chat online", href: "https://humantraffickinghotline.org/en/chat" },
    other: { label: "TTY: 711", href: "tel:711" },
    source: "https://humantraffickinghotline.org/en",
    checked_on: "2026-12-23",
  },
  {
    id: "trevor",
    name: "The Trevor Project",
    who_it_helps: "LGBTQ+ young people in crisis.",
    hours: "24 hours a day, every day",
    call: { label: "Call 866-488-7386", href: "tel:+18664887386" },
    text: { label: "Text START to 678-678", href: "sms:678678?&body=START" },
    chat: { label: "Chat on their website", href: "https://www.thetrevorproject.org/get-help/" },
    other: { label: "TTY: 866-803-3699", href: "tel:+18668033699" },
    source: "https://www.thetrevorproject.org/get-help/",
    checked_on: "2026-12-24",
  },
  {
    id: "trans_lifeline",
    name: "Trans Lifeline",
    who_it_helps: "Trans people who want to talk with another trans person. For Spanish, press 2.",
    hours: "Monday to Friday, 10 AM to 6 PM Pacific (1 PM to 9 PM Eastern). Closed on some holidays.",
    call: { label: "Call 877-565-8860", href: "tel:+18775658860" },
    source: "https://translifeline.org/hotline/",
    checked_on: "2026-12-23",
  },
  {
    id: "samhsa",
    name: "SAMHSA National Helpline",
    who_it_helps: "Anyone looking for treatment for mental health, alcohol or drugs. They refer you to local help; they don't give counseling.",
    hours: "24 hours a day, every day",
    call: { label: "Call 800-662-4357", href: "tel:+18006624357" },
    text: { label: "Text your ZIP code to 435748 (English only)", href: "sms:435748" },
    other: { label: "TTY: 800-487-4889", href: "tel:+18004874889" },
    source: "https://www.samhsa.gov/find-help/helplines/national-helpline",
    checked_on: "2026-12-24",
  },
];

/** NAMI says to call 988 in a crisis, so its HelpLine is listed apart from the crisis numbers. */
export const NAMI_HELPLINE: CrisisNumber = {
  id: "nami",
  name: "NAMI HelpLine",
  who_it_helps: "Peer support and information about living with mental illness. It isn't a crisis line.",
  hours: "Monday to Friday, 10 AM to 10 PM Eastern",
  call: { label: "Call 800-950-6264", href: "tel:+18009506264" },
  text: { label: "Text HELPLINE to 62640", href: "sms:62640?&body=HELPLINE" },
  source: "https://www.nami.org/nami-news/nami-helpline-launches-a-new-nationwide-texting-support-option/",
  checked_on: "2026-12-24",
};

export function crisis_number(id: string): CrisisNumber {
  const found = CRISIS_NUMBERS.find(service => service.id === id);
  if (!found) throw new Error(`No crisis number is listed for "${id}"`);
  return found;
}

/** The number alone, for a service that takes calls: "800-799-7233". */
export function crisis_phone(id: string): string {
  const { call } = crisis_number(id);
  if (!call) throw new Error(`"${id}" doesn't take calls`);
  return call.label.replace(/^Call /, "");
}

/** "Call 800-799-7233 or text START to 88788" */
export function ways_to_reach(id: string): string {
  const { call, text } = crisis_number(id);
  return [call?.label, text?.label].filter(Boolean).join(" or ").replace(/ or Text /, " or text ");
}
