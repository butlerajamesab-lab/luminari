import { ExternalLink, MessageSquare, Phone } from "lucide-react";

/**
 * Read December 23, 2026 at the hotline's own site; the phone and text numbers
 * match the Office for Victims of Crime listing. Recheck both before changing.
 */
export const DOMESTIC_VIOLENCE_HOTLINE = {
  name: "National Domestic Violence Hotline",
  phone_label: "800-799-7233",
  phone_href: "tel:+18007997233",
  text_href: "sms:88788?&body=START",
  chat_href: "https://www.thehotline.org/",
  spanish_href: "https://espanol.thehotline.org/",
  deaf_video_label: "855-812-1001",
  source_url: "https://www.thehotline.org/",
  cross_check_url: "https://ovc.ojp.gov/node/28296",
  checked_on: "December 23, 2026",
} as const;

const ACTION_CLASS =
  "flex min-h-11 items-center gap-3 rounded-md border border-white/20 px-4 py-3 text-base font-medium text-[#f5f0e6] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5f0e6]";

export function DomesticViolenceHelp() {
  const hotline = DOMESTIC_VIOLENCE_HOTLINE;
  return (
    <section
      aria-label={hotline.name}
      className="mb-3 space-y-3 rounded-lg border border-white/15 bg-black/20 p-4 text-sm leading-relaxed text-[#f5f0e6]"
    >
      <p>
        <strong>In danger right now? <a href="tel:911" className="underline underline-offset-4">Call 911</a>.</strong>
      </p>
      <p>{hotline.name}. Free, confidential, 24 hours a day, every day.</p>
      <div className="space-y-2">
        <a href={hotline.phone_href} className={ACTION_CLASS}>
          <Phone size={18} aria-hidden="true" /> Call {hotline.phone_label}
        </a>
        <a href={hotline.text_href} className={ACTION_CLASS}>
          <MessageSquare size={18} aria-hidden="true" /> Text START to 88788
        </a>
        <a href={hotline.chat_href} target="_blank" rel="noopener noreferrer" className={ACTION_CLASS}>
          <ExternalLink size={18} aria-hidden="true" /> Chat at thehotline.org
        </a>
        <a href={hotline.spanish_href} target="_blank" rel="noopener noreferrer" lang="es" className={ACTION_CLASS}>
          <ExternalLink size={18} aria-hidden="true" /> En español
        </a>
      </div>
      <p>Deaf or hard of hearing, by video phone: {hotline.deaf_video_label}. Message and data rates may apply to texts.</p>
      <p>
        Someone may be able to see what you do on this device, and browsing history can't be fully erased. If that worries
        you, call from a phone they can't check.
      </p>
      <p className="text-xs text-[#f5f0e6]/75">
        Checked {hotline.checked_on} at <a href={hotline.source_url} target="_blank" rel="noopener noreferrer" className="underline">the hotline's own site</a>.
      </p>
    </section>
  );
}
