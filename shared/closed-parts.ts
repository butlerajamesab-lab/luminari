/**
 * Parts of a page that can't do their job yet. Each shows its sentence in place of its
 * form or list, so nobody types something that won't be kept. The code behind each stays:
 * take a line out here to open that part again, once it saves and has been tried.
 */
export type ClosedPart = { words: string; link?: { label: string; href: string } };

const NOT_SAVED = "This part isn't working yet, so it's closed. Nothing typed here would be saved.";
const NOTHING_CHANGES = "This part isn't working yet, so it's closed. Nothing here changes your case.";
const FIND_AN_OFFICE = { label: "Find an Office", href: "/find-an-office" };

export const CLOSED_PARTS: Readonly<Record<string, ClosedPart>> = {
  front_door: { words: NOT_SAVED, link: { label: "Tell your story in Intake", href: "/intake" } },
  outside_partners: { words: NOT_SAVED },
  investigative_query: { words: NOT_SAVED },
  time_travel: { words: NOT_SAVED },
  entity_transparency: { words: NOT_SAVED },
  workbench_strategy: { words: NOTHING_CHANGES },
  workbench_escalation: {
    words: "This part isn't working yet, so it's closed. Nothing is sent to anyone from here. Find an Office lists government offices and how to reach them.",
    link: FIND_AN_OFFICE,
  },
  workbench_remedy: {
    words: "This part isn't working yet, so it's closed. It can't make documents or settlement figures. You can write a letter in LumenSend.",
    link: { label: "LumenSend", href: "/lumensend" },
  },
  workbench_memory: { words: NOTHING_CHANGES },
  workbench_reform: { words: NOT_SAVED },
  workbench_policy: { words: NOTHING_CHANGES },
  workbench_share: {
    words: "Sharing a case isn't open yet, so no link can be made here. You can download your whole case from Exports and decide yourself who sees it.",
    link: { label: "Exports", href: "/exports" },
  },
  workbench_attorney: {
    words: "This part isn't working yet, so it's closed. We don't have a list of attorneys to match you with. Find Help can point you to legal aid.",
    link: { label: "Find Help", href: "/find-help" },
  },
  workbench_patterns: { words: "This part isn't working yet, so it's closed. Nothing here compares your case with anyone else's." },
  job_board: {
    words: "The Job Board isn't open yet. Find an Office lists American Job Centers, where you can get help looking for work, and apprenticeship offices.",
    link: FIND_AN_OFFICE,
  },
};
