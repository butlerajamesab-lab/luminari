import { Link } from "wouter";
import { ExternalLink } from "lucide-react";
import { ACTION_CLASS, ContactCard, format_date, OfficeLine, SELECT_CLASS } from "@/pages/FindHelp";
import type { CheckedOffices, FindHelpContact } from "@shared/find-help";
import { ALL_PLACES } from "@shared/jurisdiction-substrate";

export interface WhereToFileAnswer {
  checked_offices: CheckedOffices | null;
  agencies: Array<{ id: number; name: string; handles: string | null; site: string | null }>;
  national_offices: FindHelpContact[];
  find_help_path: string;
  deadline_assessment: { message: string; jurisdiction_code: string | null };
}

/** The offices for the person's own state, the national ones, and where to ask about time. */
export function WhereToFile({ answer, on_jurisdiction_change }: {
  answer: WhereToFileAnswer;
  on_jurisdiction_change: (value: string) => void;
}) {
  const checked = answer.checked_offices;
  const code = answer.deadline_assessment.jurisdiction_code;
  const place_name = ALL_PLACES.find(place => place.code === code)?.name;
  return (
    <div className="space-y-6">
      <section aria-labelledby="time-limit" className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
        <h3 id="time-limit" className="text-lg font-semibold">Your time limit</h3>
        <p>{answer.deadline_assessment.message}</p>
        <Link href={answer.find_help_path} className={ACTION_CLASS}>Open Find Help</Link>
      </section>

      <section aria-labelledby="state-offices" className="space-y-3">
        <h3 id="state-offices" className="text-lg font-semibold">
          {place_name ? `Offices in ${place_name}` : "Offices in your state"}
        </h3>
        <label className="block max-w-sm font-medium">State or territory
          <select className={SELECT_CLASS} value={place_name && code ? code : ""} onChange={event => on_jurisdiction_change(event.target.value)}>
            <option value="">Choose one</option>
            {ALL_PLACES.map(place => <option key={place.code} value={place.code}>{place.name}</option>)}
          </select>
        </label>
        {!place_name ? (
          <p>Choose your state to see its offices.</p>
        ) : !checked && answer.agencies.length === 0 ? (
          <p>We don't have {place_name}'s offices for this on this page yet. The offices below take people from every state.</p>
        ) : (
          <>
            {checked && (
              <>
                <p className="text-sm text-muted-foreground">We read these at their own sources on {format_date(checked.checked_on)}. Numbers can change. If one doesn't work, call 211.</p>
                <ul className="space-y-3">
                  {checked.offices.map(office => (
                    <li key={`${office.name} ${office.phone}`} className="rounded-lg border border-border p-4">
                      <OfficeLine office={office} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {answer.agencies.length > 0 && (
              <p className="text-sm text-muted-foreground">We haven't checked these yet. Confirm with the office before you file.</p>
            )}
            <ul className="space-y-3">
              {answer.agencies.map(office => (
                <li key={office.id} className="space-y-3 rounded-lg border border-border p-4">
                  <h4 className="font-semibold">{office.name}</h4>
                  {office.handles && <p className="text-sm">{office.handles}</p>}
                  {office.site && (
                    <a href={office.site} target="_blank" rel="noopener noreferrer" className={ACTION_CLASS}>
                      <ExternalLink size={18} aria-hidden="true" /> Open their site
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="national-offices" className="space-y-3">
        <h3 id="national-offices" className="text-lg font-semibold">Offices that help in every state</h3>
        <ul className="space-y-3">
          {answer.national_offices.map(contact => <ContactCard key={contact.name} contact={contact} />)}
        </ul>
      </section>
    </div>
  );
}
