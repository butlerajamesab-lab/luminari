import { useState } from "react";
import { Link } from "wouter";
import { ExternalLink, Globe, Mail, MapPin, Phone, Shield } from "lucide-react";
import type { SupportEntry, SupportGroup, SupportHelp } from "@shared/support-help";
import { PhoneNumbers } from "@/components/PhoneNumbers";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { topic_help } from "@/lib/help-links";
import { trpc } from "@/lib/trpc";

const SHOWN_FIRST = 3;
const CONTACT_CLASS = "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-2";

function Entry({ entry }: { entry: SupportEntry }) {
  return (
    <li className="space-y-1 rounded-lg border border-border bg-background p-3">
      <p className="text-sm font-semibold text-foreground">{entry.name}</p>
      {entry.place && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3" aria-hidden="true" />Serves {entry.place}</p>
      )}
      {[entry.who_for, entry.about, entry.how_to_apply].map((words, index) => words && (
        <p key={index} className="text-sm text-muted-foreground">{words}</p>
      ))}
      <div className="flex flex-wrap gap-x-4">
        {entry.phone && <PhoneNumbers value={entry.phone} className={CONTACT_CLASS} icon={<Phone className="h-4 w-4 shrink-0" aria-hidden="true" />} />}
        {entry.website && (
          <a href={entry.website} target="_blank" rel="noopener noreferrer" aria-label={`Website of ${entry.name}, opens in a new tab`} className={CONTACT_CLASS}>
            <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />Website<ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
        {entry.email && (
          <a href={`mailto:${entry.email}`} className={CONTACT_CLASS}><Mail className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-all">{entry.email}</span></a>
        )}
      </div>
    </li>
  );
}

function Group({ group }: { group: SupportGroup }) {
  const [show_all, set_show_all] = useState(false);
  const more = group.entries.length - SHOWN_FIRST;
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-medium text-foreground">{group.label}</h4>
      <ul className="space-y-2">
        {(show_all ? group.entries : group.entries.slice(0, SHOWN_FIRST)).map(entry => <Entry key={entry.id} entry={entry} />)}
      </ul>
      {more > 0 && !show_all && (
        <Button variant="outline" size="sm" className="min-h-11" onClick={() => set_show_all(true)}>
          Show {more} more<span className="sr-only"> for {group.label}</span>
        </Button>
      )}
    </section>
  );
}

function FindHelpLink({ href, children = "Open Find Help" }: { href: string; children?: string }) {
  return (
    <Link href={href} className="flex min-h-11 w-fit items-center rounded-md border border-border px-4 py-2 text-sm font-medium underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

/** Help for a case, by kind and place. When there is none, or it can't be read, it says so. */
export function SupportHelpCard({ help, loading, failed, on_retry }: {
  help: SupportHelp | undefined;
  loading: boolean;
  failed: boolean;
  on_retry: () => void;
}) {
  const place = help?.state?.name ?? null;
  const own_page = topic_help(help?.topic ?? null, help?.state?.code ?? null);
  const found = !!help && help.start_with.length + help.state_help.length + help.federal_help.length > 0;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Shield className="h-5 w-5 text-primary" aria-hidden="true" />
          Support Resources For You
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? <p role="status" className="text-sm text-muted-foreground">Looking for help that fits this case…</p>
          : failed || !help ? (
            <div role="alert" className="space-y-3 text-sm">
              <p>We couldn't load this list. Your case is saved, and nothing in it changed.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-11" onClick={on_retry}>Try again</Button>
                <FindHelpLink href="/find-help" />
              </div>
            </div>
          ) : (
            <>
              {!help.topic_known && <p className="text-sm">We don't have a list for this kind of problem yet. The link below shows who to call.</p>}
              {help.topic_known && !place && <p className="text-sm">This case has no state set, so only nationwide help is shown. You can pick a state in Find Help.</p>}
              {help.start_with.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold">Start here</h3>
                  {help.start_with.map(group => <Group key={group.label} group={group} />)}
                </div>
              )}
              {place && help.state_help.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold">In {place}</h3>
                  {help.state_help.map(group => <Group key={group.label} group={group} />)}
                </div>
              )}
              {place && help.nothing_for.length > 0 && (
                <p className="text-sm text-muted-foreground">We have nothing on file in {place} for: {help.nothing_for.join("; ")}. The link below may show who to call.</p>
              )}
              {place && help.unconfirmed_for.length > 0 && (
                <p className="text-sm text-muted-foreground">We don't have a confirmed number yet in {place} for: {help.unconfirmed_for.join("; ")}. The link below may show who to call.</p>
              )}
              {help.federal_help.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold">Anywhere in the country</h3>
                  {help.federal_help.map(group => <Group key={group.label} group={group} />)}
                </div>
              )}
              {own_page
                ? <FindHelpLink href={own_page.href}>{`See who to call: ${own_page.label}`}</FindHelpLink>
                : <FindHelpLink href={help.find_help_path} />}
              {found && (
                <p className="text-xs text-muted-foreground">
                  Listed by kind of help and place, not ranked. We haven't checked every number, so if one doesn't work, use the website. Each office decides who it can help.
                </p>
              )}
            </>
          )}
      </CardContent>
    </Card>
  );
}

export function CaseSupportRecommendations({ caseId }: { caseId: number }) {
  const { data, isLoading, isError, refetch } = trpc.supportMatcher.matchForCase.useQuery(
    { caseId },
    { enabled: !!caseId, staleTime: 60_000 },
  );
  return <SupportHelpCard help={data} loading={isLoading} failed={isError} on_retry={() => void refetch()} />;
}
