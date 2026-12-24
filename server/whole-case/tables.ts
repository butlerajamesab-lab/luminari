/**
 * Every table that holds something of a case is on one of these two lists,
 * a table that reaches the case through another one included.
 * whole-case.test.ts fails when a table is on neither, and the download itself
 * says so if the live database has one we don't know.
 */

/** How a table names the case: its number, its number or uuid as text, its uuid, or the intake it came through. */
export type CaseKey = "number" | "text" | "uuid" | "intake";

export type CaseTable = {
  table: string;
  column: string;
  key: CaseKey;
  /** Read through another table when this one doesn't name the case itself. */
  through?: { table: string; column: string; own_column: string };
  section: Section;
  title: string;
  /** The columns the first page shows, the heading first. The rest is in the data file. */
  show: string[];
  /** Only these columns leave. For rows that are partly about someone else, or hold a code. */
  only?: string[];
  /** Rows of this table that are our own run records. */
  except?: string;
  order: string;
};

export const SECTIONS = {
  told: "What you told Lighthouse",
  to_do: "Things to do",
  letters: "Letters, requests and presentations",
  found: "What was found in your files",
  history: "What happened in this case, and who it was shared with",
} as const;
export type Section = keyof typeof SECTIONS;

const by = (key: CaseKey, section: Section, column: string) =>
  (table: string, title: string, show: string[], more: Partial<CaseTable> = {}): CaseTable =>
    ({ table, column, key, section, title, show, order: "id", ...more });
const cda = (table: string, title: string, show: string[]): CaseTable =>
  by("uuid", "found", "case_id")(table, title, show, { through: { table: "cda_runs", column: "id", own_column: "run_id" }, order: "created_at, id" });

const analysis = (table: string, title: string, show: string[]): CaseTable =>
  by("uuid", "found", "case_id")(table, title, show, { through: { table: "cda_analysis_runs", column: "id", own_column: "cda_analysis_run_id" }, order: "created_at, id" });

const told = by("number", "told", "case_id");
const to_do = by("number", "to_do", "case_id");
const letters = by("number", "letters", "case_id");
const found = by("number", "found", "case_id");
const history = by("number", "history", "case_id");
const later = by("uuid", "found", "case_id");
const intake = by("intake", "told", "intake_session_id");

export const IN_THE_DOWNLOAD: readonly CaseTable[] = [
  told("cases", "Your case", ["name", "description", "status", "created_at"], { column: "id" }),
  told("case_narratives", "Your story", ["content", "generated_at"]),
  told("chat_messages", "Chat", ["chat_role", "content", "created_at"]),
  intake("intake_sessions", "Your intake", ["session_type", "user_selected_immediate_issue", "created_at"], { order: "created_at" }),
  intake("intake_artifacts", "What came in through the intake", ["filename", "artifact_type", "source_date_from", "created_at"], { except: "artifact_type = 'intake_layer_output'", order: "created_at" }),
  intake("stabilization_snapshots", "What was most urgent", ["immediate_concern", "most_urgent_event", "deadlines", "evidence_to_preserve", "created_at"], { order: "created_at" }),
  intake("intake_message_participant_assertions", "Who wrote each message", ["author_canonical_name", "message_direction", "source_contact_name"], { order: "created_at" }),

  to_do("checklist_items", "Checklist", ["label", "description", "priority", "checked", "checked_at"], { order: "sort_order, id" }),
  to_do("missing_records", "Records still missing", ["label", "description", "legal_basis", "missing_record_status"]),
  to_do("case_flags", "Flags", ["message", "location", "flag_status", "created_at"]),
  to_do("case_state", "Where the case stands", ["procedural_path_label", "remedy_strategy_label", "claim_type", "jurisdiction", "computed_deadlines", "next_actions"]),
  to_do("remedy_paths", "Possible ways forward", ["title", "description", "estimated_timeline", "estimated_cost", "remedy_status"]),
  to_do("procedures", "Procedures", ["action_type", "steps", "status"]),
  to_do("canonical_workflows", "Plans", ["name", "description", "steps", "due_date", "status"]),
  to_do("case_resource_links", "Help you saved", ["resource_name", "source_lane", "created_at", "removed_at"]),
  to_do("benefit_applications", "Benefit applications", ["program_name", "benefit_app_status", "applied_at", "next_deadline", "deadline_label", "documents_needed", "documents_submitted", "confirmation_number", "denial_reason", "notes"], { key: "text" }),
  to_do("deadlines", "Deadlines", ["deadline_label", "due_at"], { key: "uuid" }),
  to_do("strategy_paths", "Strategies", ["title", "description", "path_status"], { key: "uuid" }),
  to_do("action_steps", "Steps in each strategy", ["action_text"], { key: "uuid", through: { table: "strategy_paths", column: "id", own_column: "strategy_path_id" }, order: "strategy_path_id, step_order, id" }),
  to_do("luminari_case_reviewed_intake_selection_event_v1", "What you chose to do", ["display_label", "event_type", "selected_at"], { column: "legacy_case_id", order: "selected_at, event_id" }),
  to_do("eligibility_hints", "Programs that may fit", ["program_name", "reason"], { key: "uuid" }),
  to_do("gap_records", "What is still needed", ["required_item", "why_required", "how_to_obtain"], { key: "uuid" }),

  letters("foia_requests", "Records requests", ["agency_name", "record_type", "letter_content", "foia_request_status", "submitted_at", "response_due_at"]),
  letters("lumensend_drafts", "Letters", ["subject", "recipient_name", "recipient_agency", "body", "status", "sent_at"]),
  letters("remedy_doc_generated", "Generated documents", ["document_title", "document_type", "document_content", "doc_status"], { order: "doc_id" }),
  letters("presentations", "Presentations", ["title", "description", "created_at"]),
  letters("presentation_slides", "Slides", ["title", "content", "notes"], { through: { table: "presentations", column: "id", own_column: "presentation_id" }, order: "presentation_id, order_index, id" }),
  letters("procedural_outputs", "Drafted steps", ["output_type", "output_text"], { key: "uuid" }),

  found("quotes", "Quotes", ["quote_text", "page_number", "context"]),
  found("claims", "Claims", ["claim_text", "claim_type", "date_referenced"]),
  found("findings", "Findings", ["title", "description", "significance"]),
  found("signal_flags", "Flags on your files", ["flag_type", "description"]),
  found("signals", "Signals", ["signal_type", "description", "created_at"]),
  found("evidence", "Evidence notes", ["type", "content", "created_at"]),
  found("case_evidence", "Evidence for each point", ["description", "document_type", "source_url", "verification_status"], { key: "text", order: "created_at" }),
  found("case_viability_context", "Dates used to check the time limits", ["incident_date", "filing_date", "as_of"], { key: "text", order: "created_at" }),
  found("claim_element_evaluations", "What must be shown, and where it stands", ["element_id", "evaluation_status"], { key: "text", through: { table: "case_viability_context", column: "id", own_column: "viability_context_id" }, order: "created_at, id" }),
  found("relationships", "Connections between people and organizations", ["relationship_type", "description"]),
  found("entity_roles", "What each person or organization did in a file", ["role"], { through: { table: "documents", column: "id", own_column: "document_id" } }),
  found("relationship_evidence", "What each connection rests on", ["explanation"], { through: { table: "relationships", column: "id", own_column: "relationship_id" } }),
  found("entity_merge_suggestions", "Names that may be the same", ["reason", "status"]),
  found("document_correlations", "Files that go together", ["correlation_type"]),
  found("evidence_graph_edges", "Links between pieces of evidence", []),
  found("evidence_event_links", "Evidence linked to events", ["relationship"], { through: { table: "evidence", column: "id", own_column: "evidence_id" } }),
  found("evidence_proof_links", "Evidence linked to what must be proven", [], { through: { table: "evidence", column: "id", own_column: "evidence_id" } }),
  found("signal_artifact_case_links_v1", "Outside records you linked", ["artifact_title_snapshot", "relationship_type", "reviewer_notes", "created_at"], { order: "created_at" }),
  later("events", "Events", ["event_type", "description", "event_date"], { order: "event_date" }),
  later("evidence_items", "Pieces of evidence", ["label", "evidence_type"]),
  later("evidence_to_element_links", "Evidence matched to what must be shown", []),
  later("contradiction_records", "Things that don't agree", ["title", "description"]),
  later("coordination_data", "Offices that need to work together", ["coordination_summary"]),
  later("failure_modes", "What could go wrong", ["mode_type", "description"]),
  later("risk_scores", "Risks", ["risk_type"]),
  later("intake_records", "What came in", ["raw_payload", "created_at"]),
  later("source_records", "What came in, as received", ["source_payload", "created_at"]),
  later("normalized_records", "What came in, sorted", ["record_type", "normalized_payload"]),
  by("intake", "found", "intake_session_id")("intake_verification_records", "Checks made", ["assertion_text", "verification_state"], { order: "created_at" }),
  by("intake", "found", "intake_session_id")("intake_state_transitions", "Changes over time", ["target_key", "reason", "created_at"], { order: "created_at" }),
  later("cda_runs", "Claim denial analyses", ["status", "created_at"]),
  cda("cda_documents", "Claim denial: files", ["file_name", "doc_type", "received_date"]),
  cda("cda_quotes", "Claim denial: quotes", ["quote_text", "page"]),
  cda("cda_claim_ledger", "Claim denial: claims", ["claim_id", "insurer_name", "policy_number", "loss_date", "denial_date", "claimed_amount", "paid_amount"]),
  cda("cda_denial_reasons", "Claim denial: reasons given", ["reason_text_verbatim", "cited_policy_refs_verbatim", "cited_facts_verbatim"]),
  cda("cda_policy_clauses", "Claim denial: policy wording", ["clause_text_verbatim", "section_heading"]),
  cda("cda_comparison_matrix", "Claim denial: policy beside denial", ["linking_basis", "required_evidence", "missing_evidence", "conflict_evidence", "notes"]),
  cda("cda_evidence_gaps", "Claim denial: what is missing", ["description", "gap_type"]),
  cda("cda_contradictions", "Claim denial: what doesn't agree", ["explanation", "claim_reference", "denial_reference", "policy_reference"]),
  analysis("cda_anomalies", "Claim denial: what looks unusual", ["anomaly_type", "description"]),
  analysis("cda_correlations", "Claim denial: what goes together", ["correlation_type", "description"]),
  analysis("cda_influence_paths", "Claim denial: how one thing led to another", ["path_description"]),
  analysis("cda_structural_breaks", "Claim denial: where things changed", ["break_type", "description"]),
  analysis("cda_features", "Claim denial: measurements", ["feature_name"]),
  analysis("cda_vectors", "Claim denial: measurements for a computer", []),

  history("audit_trail", "Case history", ["action", "target_type", "created_at"]),
  history("provenance_audit_logs", "Checks on where things came from", ["action_type", "target_type", "created_at"]),
  history("corpus_snapshots", "Saved versions of your file list", ["version", "snapshot_status", "created_at"]),
  history("share_links", "Links you shared", ["label", "permissions", "created_at", "expires_at", "revoked_at", "access_count", "last_accessed_at"],
    { only: ["id", "label", "permissions", "created_at", "expires_at", "revoked_at", "access_count", "last_accessed_at"] }),
  history("case_collaborators", "People given access", ["case_collaborators_access_level_enum", "granted_at"],
    { only: ["id", "case_collaborators_access_level_enum", "granted_at"] }),
];

/** Files are listed one by one, with the original beside each. */
export const FILES_TABLE = "documents";

const RUN_RECORD = "Our own record of a run: when it started, when it stopped, and its settings. What it found is in the download.";
const LINK_RECORD = "Joins two of our own case numbers. It says nothing about you.";
const ACROSS_CASES = "Compares many cases, so it isn't only yours.";

export const LEFT_OUT: Readonly<Record<string, string>> = {
  engine_runs: RUN_RECORD,
  entry_runs: RUN_RECORD,
  pipeline_runs: RUN_RECORD,
  pipeline_audit_logs: RUN_RECORD,
  export_runs: RUN_RECORD,
  doc_generation_queue: RUN_RECORD,
  upload_sessions: RUN_RECORD,
  intake_layer_runs: RUN_RECORD,
  intake_entry_run_links: RUN_RECORD,
  intake_spine_execution_leases: RUN_RECORD,
  cda_analysis_runs: RUN_RECORD,
  snapshots: RUN_RECORD,
  case_exit_guarantees: RUN_RECORD,
  lighthouse_prism_verification_requests: RUN_RECORD,
  lighthouse_prism_verification_receipts: RUN_RECORD,
  analysis_snapshots: RUN_RECORD,
  determinism_checks: RUN_RECORD,
  snapshot_integrity_checks: RUN_RECORD,
  export_artifacts: RUN_RECORD,
  backbone_update_runs: RUN_RECORD,
  civic_genome_prism_verification_binding: RUN_RECORD,
  case_identity_bridge: LINK_RECORD,
  case_intake_links: LINK_RECORD,
  patterns: ACROSS_CASES,
  pattern_occurrences: ACROSS_CASES,
  pattern_scope: ACROSS_CASES,
  correlation_matches: ACROSS_CASES,
  live_signals: ACROSS_CASES,
  strategy_memory: ACROSS_CASES,
  pattern_feedback_loop: ACROSS_CASES,
  signal_convergences: "Compares a point in your case with public records. The point itself is in the download.",
  intake_signals: "Repeats what was found in your case, which is in the download.",
  federal_litigation_cases: "Public court cases, not yours.",
  user_feedback: "Messages you sent to the Lighthouse team. They belong to your account, not to a case.",
};

/** The first page says these in one plain list. */
export const LEFT_OUT_IN_WORDS = [
  "The codes of links you shared, from our own records. The dates and the kind of access are in here. Your own words and files are never changed.",
  "The addresses where Lighthouse stores your files. The files themselves are in here.",
  "Our own records of when each check ran. What the checks found is in here.",
  "Anything that compares your case with other people's cases.",
  "Things you saved without choosing a case, and messages you sent to the Lighthouse team.",
];

/** The column names that say a table holds something of a case. */
export const CASE_COLUMN = /^(?:legacy_|lighthouse_)?case_(?:id|uuid)$|^(?:source_)?intake_session_id$/;
