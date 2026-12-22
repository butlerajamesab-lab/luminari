import type { CSSProperties, ReactNode } from "react";
import { Link, useRoute } from "wouter";
import { useAuth } from "@/core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { two_step_sign_in_enabled, two_step_sign_in_url } from "@/lib/two-step-sign-in";
import {
  RECOGNITION_ATLAS_GATE_PATH,
  field_state_label,
  group_gate_fields,
  read_nation_key,
  recognition_atlas_gate_nation_path,
  safe_citation_url,
  section_lock_label,
  type gate_field,
  type gate_nation,
  type gate_page,
} from "@/lib/recognition-atlas-gate";

const tone = {
  bg: "#0c0f14",
  paper: "#f0ece4",
  muted: "rgba(240,236,228,0.72)",
  card_bg: "rgba(255,255,255,0.035)",
  card_border: "rgba(255,255,255,0.09)",
  gold: "#D4A017",
  blue: "#7eb3e8",
};

const card: CSSProperties = {
  border: `1px solid ${tone.card_border}`,
  background: tone.card_bg,
  borderRadius: 18,
  padding: "1.25rem",
};
const link: CSSProperties = { color: tone.blue, overflowWrap: "anywhere" };

function page_shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main style={{ minHeight: "100vh", background: tone.bg, color: tone.paper, fontFamily: "Inter, system-ui, sans-serif", padding: "clamp(1.25rem, 3vw, 3rem)" }}>
      <div style={{ maxWidth: 860, margin: "0 auto" }}>
        <nav style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", marginBottom: "1.5rem" }}>
          <Link href="/recognition-atlas" style={link}>Recognition Atlas</Link>
          <Link href={RECOGNITION_ATLAS_GATE_PATH} style={link}>All council review sets</Link>
        </nav>
        <h1 style={{ fontSize: "clamp(1.9rem, 5vw, 3rem)", lineHeight: 1.1, margin: "0 0 1rem" }}>{title}</h1>
        {children}
      </div>
    </main>
  );
}

function read_problem({ error, return_path, retry }: { error: { data?: { code?: string } | null }; return_path: string; retry: () => void }) {
  const code = error.data?.code;
  if (code === "FORBIDDEN" || code === "UNAUTHORIZED") {
    return (
      <section style={card} role="alert">
        <p style={{ marginTop: 0, lineHeight: 1.6 }}>These sets open only after two-step sign-in.</p>
        {two_step_sign_in_enabled(import.meta.env)
          ? <Link href={two_step_sign_in_url(return_path)} style={link}>Continue to two-step sign-in</Link>
          : <p style={{ color: tone.muted, marginBottom: 0 }}>Two-step sign-in is not turned on in Lighthouse yet.</p>}
      </section>
    );
  }
  return (
    <section style={card} role="alert">
      <p style={{ marginTop: 0, lineHeight: 1.6 }}>
        {code === "NOT_FOUND" ? "No set is loaded for that nation." : "Lighthouse couldn't read the set. Nothing was changed."}
      </p>
      {code !== "NOT_FOUND" && <button type="button" onClick={retry} style={{ ...link, background: "none", border: `1px solid ${tone.blue}`, borderRadius: 8, minHeight: 44, padding: "0 1rem", cursor: "pointer" }}>Try again</button>}
    </section>
  );
}

function field_row(field: gate_field) {
  const citation = safe_citation_url(field.citation_url);
  return (
    <li key={field.field_id} style={{ borderTop: `1px solid ${tone.card_border}`, padding: "0.9rem 0" }}>
      <p lang={field.language_tag ?? undefined} style={{ margin: 0, lineHeight: 1.7, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{field.value_text}</p>
      <p style={{ color: tone.muted, fontSize: 13, margin: "0.45rem 0 0" }}>
        {field.source_posture === "structured_extraction_from_public_record" && "Public record, not the nation's words. "}
        {field.source_posture === "lighthouse_analysis_pending_tribal_review" && "Luminari's analysis, not the nation's words. "}
        {field.source_posture === "external_source" && "Outside source, not the nation's words. "}
        {citation && <>From <a href={citation} target="_blank" rel="noreferrer" style={link}>{field.citation_title || citation}</a>. </>}
        {field_state_label(field.field_state)}
      </p>
    </li>
  );
}

function NationSet({ nation_key }: { nation_key: string }) {
  const page_query = trpc.tribal_council_gate.admin.page.useQuery({ nation_key }, { retry: false });
  if (page_query.isLoading) return page_shell({ title: "Council review set", children: <p role="status">Loading</p> });
  if (page_query.error || !page_query.data) {
    return page_shell({
      title: "Council review set",
      children: read_problem({ error: page_query.error ?? {}, return_path: recognition_atlas_gate_nation_path(nation_key), retry: () => void page_query.refetch() }),
    });
  }
  const { layout, sections, fields } = page_query.data as unknown as gate_page;
  const website = safe_citation_url(layout.website_url);
  return page_shell({
    title: layout.display_name || layout.nation_name,
    children: (
      <>
        <p style={{ color: tone.gold, lineHeight: 1.6 }}>
          A stand-in gathered from public pages. The nation&apos;s council has not approved it unless a line below says so.
        </p>
        {website && <p><a href={website} target="_blank" rel="noreferrer" style={link}>{layout.nation_name} website</a></p>}
        {group_gate_fields(sections, fields).map(({ section, fields: section_fields }) => (
          <section key={section.section_key} style={{ ...card, marginTop: "1.25rem" }}>
            <h2 style={{ margin: 0, fontSize: "1.35rem" }}>{section.title}</h2>
            <p style={{ color: tone.muted, fontSize: 13 }}>{section_lock_label(section)}</p>
            {section_fields.length === 0
              ? <p style={{ color: tone.muted, marginBottom: 0 }}>Nothing is loaded in this section.</p>
              : <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>{section_fields.map(field_row)}</ul>}
          </section>
        ))}
      </>
    ),
  });
}

function NationList() {
  const nations_query = trpc.tribal_council_gate.admin.nations.useQuery(undefined, { retry: false });
  const title = "Council review sets";
  if (nations_query.isLoading) return page_shell({ title, children: <p role="status">Loading</p> });
  if (nations_query.error || !nations_query.data) {
    return page_shell({ title, children: read_problem({ error: nations_query.error ?? {}, return_path: RECOGNITION_ATLAS_GATE_PATH, retry: () => void nations_query.refetch() }) });
  }
  const nations = nations_query.data as unknown as gate_nation[];
  return page_shell({
    title,
    children: nations.length === 0 ? <p>No sets are loaded yet.</p> : (
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.85rem" }}>
        {nations.map((nation) => (
          <li key={nation.nation_key} style={card}>
            <Link href={recognition_atlas_gate_nation_path(nation.nation_key)} style={{ ...link, fontWeight: 700, fontSize: "1.1rem" }}>{nation.nation_name}</Link>
            <p style={{ color: tone.muted, margin: "0.4rem 0 0" }}>
              {Number(nation.field_count)} passages, {Number(nation.public_sections) === 0 ? "nothing public" : `${Number(nation.public_sections)} public sections`}
            </p>
          </li>
        ))}
      </ul>
    ),
  });
}

/**
 * Reads the tribal council gate for an admin. The server decides who may read
 * (adminProcedure plus aal2) and logs each read; this page only skips asking
 * when the person is not an admin.
 */
export default function recognition_atlas_gate_page() {
  const { user, loading } = useAuth();
  const [, params] = useRoute(`${RECOGNITION_ATLAS_GATE_PATH}/:nation_key`);
  if (loading) return page_shell({ title: "Council review sets", children: <p role="status">Loading</p> });
  if (user?.role !== "admin") {
    return page_shell({
      title: "Council review sets",
      children: <section style={card}><p style={{ margin: 0, lineHeight: 1.6 }}>These sets stay closed until each nation&apos;s council has reviewed them.</p></section>,
    });
  }
  return params?.nation_key ? <NationSet nation_key={read_nation_key(params.nation_key)} /> : <NationList />;
}
