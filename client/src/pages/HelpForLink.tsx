/**
 * HelpForLink: what one Welcome help link opens when its steps aren't checked
 * yet. The offices ship with the page, so it works signed out.
 */
import { useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { ExternalLink } from "lucide-react";
import { DomesticViolenceHelp } from "@/components/lighthouse/DomesticViolenceHelp";
import { StationNav } from "@/components/station-nav";
import {
  HELP_CONTACTS, HELP_LINKS_CHECKED_ON, STATE_OFFICES, STATE_OFFICE_NAMES, closed_note, find_help_link,
  type HelpLink, type HelpOffice,
} from "@/lib/help-links";
import { ACTION_CLASS, LinkedText, PLACES, SELECT_CLASS, format_date, site_label } from "@/pages/FindHelp";
import NotFound from "@/pages/NotFound";

function OfficeCard({ office }: { office: HelpOffice }) {
  const closed = closed_note(office, new Date().toLocaleDateString("en-CA"));
  return (
    <li className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="text-lg font-semibold"><LinkedText text={office.name} /></h3>
      {closed && <p className="font-medium">{closed}</p>}
      {office.serves && <p>Serves {office.serves}.</p>}
      {office.what_they_do && <p><LinkedText text={office.what_they_do} /></p>}
      {office.phone && <p className="text-lg"><strong>Call:</strong> <LinkedText text={office.phone} /></p>}
      {office.hours && <p>Open {office.hours}.</p>}
      {office.web && (
        <a href={office.web} target="_blank" rel="noopener noreferrer" className={ACTION_CLASS}>
          <ExternalLink size={18} aria-hidden="true" /> Open {site_label(office.web)}
        </a>
      )}
      <p className="text-sm text-muted-foreground">
        Source: <a href={office.source} target="_blank" rel="noopener noreferrer" className="underline">{site_label(office.source)}</a>
        {office.read_on && <>, read {format_date(office.read_on)}</>}.
      </p>
    </li>
  );
}

function StateOffices({ help, state_code, place_name }: { help: HelpLink; state_code: string; place_name: string }) {
  const offices = help.state_offices.flatMap(kind => STATE_OFFICES[kind]?.[state_code] ?? []);
  const missing = help.state_offices.filter(kind => !STATE_OFFICES[kind]?.[state_code]);
  return (
    <section aria-labelledby="state-offices" className="space-y-4">
      <h2 id="state-offices" className="text-xl font-semibold">Who can help in {place_name}</h2>
      {offices.length > 0 && (
        <ul className="space-y-4">{offices.map(office => <OfficeCard key={`${office.name} ${office.phone} ${office.serves}`} office={office} />)}</ul>
      )}
      {missing.map(kind => (
        <p key={kind}>We haven't confirmed the {STATE_OFFICE_NAMES[kind]} for {place_name} yet. Call <a href="tel:211" className="underline">211</a> and ask for it.</p>
      ))}
    </section>
  );
}

export function HelpForLinkContent({ situation, help }: { situation: string; help: HelpLink }) {
  const requested_state = new URLSearchParams(useSearch()).get("state")?.toUpperCase();
  const [state_code, set_state_code] = useState(PLACES.find(place => place.code === requested_state)?.code ?? "");
  const place_name = PLACES.find(place => place.code === state_code)?.name;
  // The hotline panel already covers this contact, with text, chat and Spanish.
  const show_hotline = situation === "domestic_violence";
  const contacts = help.contacts.filter(id => !(show_hotline && id === "dv_hotline"));

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-3xl space-y-6 text-base leading-relaxed">
        <StationNav />
        <header className="space-y-2">
          <h1 className="text-3xl font-bold">{help.label}</h1>
          <p>In danger right now? <a href="tel:911" className="underline">Call 911</a>.</p>
          <p>{help.notice}</p>
        </header>
        <p><strong>Do this first:</strong> <LinkedText text={help.do_first} /></p>
        {show_hotline && <div className="rounded-lg bg-[#1a1f2b]"><DomesticViolenceHelp /></div>}

        {help.deadlines.length > 0 && (
          <section aria-labelledby="time-limits" className="space-y-3">
            <h2 id="time-limits" className="text-xl font-semibold">Time limits</h2>
            {help.deadlines.map(deadline => (
              <p key={deadline.text}>{deadline.text} (<a href={deadline.source} target="_blank" rel="noopener noreferrer" className="underline">{deadline.label}</a>)</p>
            ))}
          </section>
        )}

        {help.not_confirmed.length > 0 && (
          <section aria-labelledby="not-confirmed" className="space-y-2 rounded-lg border border-border p-4">
            <h2 id="not-confirmed" className="text-lg font-semibold">What we haven't confirmed</h2>
            <ul className="list-disc space-y-1 pl-5">{help.not_confirmed.map(fact => <li key={fact}>{fact}</li>)}</ul>
            <p>Ask about {help.not_confirmed.length > 1 ? "these" : "this"} when you call an office below.</p>
          </section>
        )}

        {help.state_offices.length > 0 && (
          <label className="block font-medium">Which state or territory?
            <select className={SELECT_CLASS} value={state_code} onChange={event => set_state_code(event.target.value)}>
              <option value="">Choose one to see its offices</option>
              {PLACES.map(place => <option key={place.code} value={place.code}>{place.name}</option>)}
            </select>
          </label>
        )}
        {help.state_offices.length > 0 && place_name && <StateOffices help={help} state_code={state_code} place_name={place_name} />}

        <section aria-labelledby="any-state" className="space-y-4">
          <h2 id="any-state" className="text-xl font-semibold">Who can help in any state</h2>
          <ul className="space-y-4">{contacts.map(id => <OfficeCard key={id} office={HELP_CONTACTS[id]} />)}</ul>
          <p className="text-sm text-muted-foreground">Checked {format_date(HELP_LINKS_CHECKED_ON)}. Numbers can change. If one doesn't work, call <a href="tel:211" className="underline">211</a>.</p>
        </section>

        <section aria-labelledby="own-record" className="space-y-3 border-t border-border pt-6">
          <h2 id="own-record" className="text-xl font-semibold">Keep a record of it here</h2>
          <p>You can also tell us what happened and build a case file with your documents. It doesn't contact any office for you.</p>
          <Link href={`/intake?situation=${encodeURIComponent(situation)}`} className={ACTION_CLASS}>Tell us what happened</Link>
        </section>
      </div>
    </main>
  );
}

export default function HelpForLink() {
  const { situation = "" } = useParams<{ situation: string }>();
  const help = find_help_link(situation);
  return help ? <HelpForLinkContent key={situation} situation={situation} help={help} /> : <NotFound />;
}
