/**
 * Parts of a page that can't do their job yet. Each shows its sentence in place of its
 * form or list, so nobody types something that won't be kept. The code behind each stays:
 * take a line out here to open that part again, once it saves and has been tried.
 */
export type ClosedPart = { words: string; link?: { label: string; href: string } };

const NOT_SAVED = "This part isn't working yet, so it's closed. Nothing typed here would be saved.";
const FIND_AN_OFFICE = { label: "Find an Office", href: "/find-an-office" };

export const CLOSED_PARTS: Readonly<Record<string, ClosedPart>> = {
  front_door: { words: NOT_SAVED, link: { label: "Tell your story in Intake", href: "/intake" } },
  outside_partners: { words: NOT_SAVED },
  investigative_query: { words: NOT_SAVED },
  time_travel: { words: NOT_SAVED },
  entity_transparency: { words: NOT_SAVED },
  workbench_reform: { words: NOT_SAVED },
  job_board: {
    words: "The Job Board isn't open yet. Find an Office lists American Job Centers, where you can get help looking for work, and apprenticeship offices.",
    link: FIND_AN_OFFICE,
  },
};
