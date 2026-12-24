import { UNAUTHED_ERR_MSG } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { eq, inArray, sql } from "drizzle-orm";
import {
  assemblyExhibitIndex,
  assemblyFilingPackets,
  assemblyGeneratedSections,
  caseCollaborators,
  cases,
  checklistItems,
  documents,
  missingRecords,
  generatedDocuments,
  presentations,
  presentationSlides,
  problemIntakeSessions,
  remedyDocRequirements,
  remedyPaths,
  remedySteps,
  shareableCaseLinks,
  signalExtractions,
  strategyMatterProfile,
  strategyMissingEvidenceTasks,
} from "../../drizzle/schema";
import { db, getCase, verifyCaseOwnership, verifyCaseWriteAccess } from "../db";
import { middleware } from "./trpc";
import type { RuntimeUser } from "./user-resolver";

/**
 * Who may open or change a case.
 *
 * A case is open to the person who owns it, to people that person shared it
 * with, and to an administrator who signed in. Everyone else is refused with
 * one answer, whether the case is someone else's or does not exist.
 *
 * "read" and "write" follow what the owner granted. "owner" is for sharing the
 * case onward, which stays the owner's decision.
 *
 * Put `case_access(...)` after `.input(...)` on any procedure
 * that takes a case number, and name the inputs that point at something kept
 * inside a case. Each of those is looked up, and must sit in a case the
 * caller may open.
 */
export type CaseAccessLevel = "read" | "write" | "owner";
type CaseUser = Pick<RuntimeUser, "id" | "role" | "login_method">;
type RecordOwner = { case_id?: unknown; user_id?: unknown };

const REFUSED = "Access denied: you do not have access to this case";
const refused = () => new TRPCError({ code: "FORBIDDEN", message: REFUSED });

/** The synthesized public-read operator is not a person who signed in. */
const is_public_read_operator = (user: CaseUser) => user.login_method === "single_operator_public_read";
const is_signed_in_admin = (user: CaseUser) => user.role === "admin" && !is_public_read_operator(user);

const first = async (rows: PromiseLike<RecordOwner[]>) => (await rows)[0];
const text_id = (id: unknown) => String(id);

/** How to find the case, or the person, a stored record belongs to. */
const RECORD_OWNERS = {
  filing_packet: (id: unknown) => first(db.select({ case_id: assemblyFilingPackets.caseId })
    .from(assemblyFilingPackets).where(eq(assemblyFilingPackets.id, Number(id))).limit(1)),
  filing_section: (id: unknown) => first(db.select({ case_id: assemblyGeneratedSections.caseId })
    .from(assemblyGeneratedSections).where(eq(assemblyGeneratedSections.id, Number(id))).limit(1)),
  filing_exhibit: (id: unknown) => first(db.select({ case_id: assemblyExhibitIndex.caseId })
    .from(assemblyExhibitIndex).where(eq(assemblyExhibitIndex.id, Number(id))).limit(1)),
  matter_profile: (id: unknown) => first(db.select({ case_id: strategyMatterProfile.caseId })
    .from(strategyMatterProfile).where(eq(strategyMatterProfile.id, Number(id))).limit(1)),
  strategy_path: (id: unknown) => first(db.select({ case_id: sql`case_id` })
    .from(sql`public.strategy_paths`).where(sql`id::text = ${text_id(id)}`).limit(1)),
  evidence_task: (id: unknown) => first(db.select({ case_id: strategyMissingEvidenceTasks.caseId })
    .from(strategyMissingEvidenceTasks).where(eq(strategyMissingEvidenceTasks.id, Number(id))).limit(1)),
  share_link: (id: unknown) => first(db.select({ case_id: shareableCaseLinks.caseId })
    .from(shareableCaseLinks).where(eq(shareableCaseLinks.id, Number(id))).limit(1)),
  missing_record: (id: unknown) => first(db.select({ case_id: missingRecords.caseId })
    .from(missingRecords).where(eq(missingRecords.id, Number(id))).limit(1)),
  checklist_item: (id: unknown) => first(db.select({ case_id: checklistItems.caseId })
    .from(checklistItems).where(eq(checklistItems.id, Number(id))).limit(1)),
  document: (id: unknown) => first(db.select({ case_id: documents.caseId })
    .from(documents).where(eq(documents.id, Number(id))).limit(1)),
  extracted_document: (id: unknown) => first(db.select({ case_id: signalExtractions.caseId })
    .from(signalExtractions).where(eq(signalExtractions.docId, Number(id))).limit(1)),
  presentation_slide: (id: unknown) => first(db.select({ case_id: presentations.caseId })
    .from(presentationSlides)
    .innerJoin(presentations, eq(presentations.id, presentationSlides.presentationId))
    .where(eq(presentationSlides.id, Number(id))).limit(1)),
  // The database's own column names: the Drizzle declarations of these three tables differ.
  evidence_graph_edge: (id: unknown) => first(db.select({ case_id: sql`case_id` })
    .from(sql`public.evidence_graph_edges`).where(sql`id = ${Number(id)}`).limit(1)),
  evidence_proof_link: (id: unknown) => first(db.select({ case_id: sql`item.case_id` })
    .from(sql`public.evidence_proof_links link join public.evidence_items item on item.id::text = link.evidence_id::text`)
    .where(sql`link.id = ${Number(id)}`).limit(1)),
  evidence_event_link: (id: unknown) => first(db.select({ case_id: sql`item.case_id` })
    .from(sql`public.evidence_event_links link join public.evidence_items item on item.id::text = link.evidence_id::text`)
    .where(sql`link.id = ${Number(id)}`).limit(1)),
  remedy_document: (id: unknown) => first(db.select({ case_id: sql`case_id`, user_id: sql`generated_by` })
    .from(sql`public.remedy_doc_generated`).where(sql`doc_id = ${text_id(id)}`).limit(1)),
  remedy_path: (id: unknown) => first(db.select({ case_id: remedyPaths.caseId, user_id: remedyPaths.userId })
    .from(remedyPaths).where(eq(remedyPaths.id, Number(id))).limit(1)),
  remedy_step: (id: unknown) => first(db.select({ case_id: remedyPaths.caseId, user_id: remedyPaths.userId })
    .from(remedySteps)
    .innerJoin(remedyPaths, eq(remedyPaths.id, remedySteps.pathId))
    .where(eq(remedySteps.id, Number(id))).limit(1)),
  remedy_requirement: (id: unknown) => first(db.select({ case_id: remedyPaths.caseId, user_id: remedyPaths.userId })
    .from(remedyDocRequirements)
    .innerJoin(remedySteps, eq(remedySteps.id, remedyDocRequirements.stepId))
    .innerJoin(remedyPaths, eq(remedyPaths.id, remedySteps.pathId))
    .where(eq(remedyDocRequirements.id, Number(id))).limit(1)),
  generated_document: (id: unknown) => first(db.select({ case_id: generatedDocuments.caseId })
    .from(generatedDocuments).where(eq(generatedDocuments.id, Number(id))).limit(1)),
  matched_case: (id: unknown) => first(db.select({ user_id: sql`user_id` })
    .from(sql`public.luminari_cases`).where(sql`id = ${Number(id)}`).limit(1)),
  intervention_submission: (id: unknown) => first(db.select({ case_id: sql`case_id` })
    .from(sql`public.intervention_submissions`).where(sql`submission_id::text = ${text_id(id)}`).limit(1)),
  intake_story: (id: unknown) => first(db.select({ user_id: problemIntakeSessions.userId })
    .from(problemIntakeSessions).where(eq(problemIntakeSessions.id, Number(id))).limit(1)),
} satisfies Record<string, (id: unknown) => Promise<RecordOwner | undefined>>;
export type CaseRecordKind = keyof typeof RECORD_OWNERS;

/** Newer tables hold the case's uuid; ownership is kept on its number. */
async function case_number(case_id: unknown): Promise<number | null> {
  if (case_id == null || case_id === "") return null;
  const as_number = Number(case_id);
  if (Number.isSafeInteger(as_number)) return as_number > 0 ? as_number : null;
  const [bridge]: Array<{ case_id: unknown }> = await db.select({ case_id: sql`legacy_case_id` })
    .from(sql`public.case_identity_bridge`)
    .where(sql`case_uuid::text = ${String(case_id).toLowerCase()}`).limit(1);
  const bridged = Number(bridge?.case_id);
  return Number.isSafeInteger(bridged) && bridged > 0 ? bridged : null;
}

export async function require_case_access(
  user: CaseUser,
  case_id: unknown,
  access: CaseAccessLevel,
): Promise<void> {
  if (is_signed_in_admin(user)) return;
  if (is_public_read_operator(user)) throw refused();
  const id = await case_number(case_id);
  if (id === null) throw refused();
  if (access === "owner") {
    if (!(await getCase(id, user.id))) throw refused();
  } else if (access === "write") await verifyCaseWriteAccess(id, user.id);
  else await verifyCaseOwnership(id, user.id);
}

/**
 * Deleting a case, or anything in it that can't be brought back, is the
 * owner's decision. A person the case was shared with is refused, whatever
 * they may change. An administrator keeps the access they have to the case.
 */
export async function require_case_delete(user: CaseUser, case_id: unknown): Promise<void> {
  if (is_public_read_operator(user)) throw refused();
  const id = await case_number(case_id);
  if (id === null) throw refused();
  if (await getCase(id, user.id)) return;
  if (is_signed_in_admin(user)) {
    await verifyCaseWriteAccess(id, user.id);
    return;
  }
  // Someone who can't open the case gets the usual refusal, not this one.
  await verifyCaseOwnership(id, user.id);
  throw new TRPCError({ code: "FORBIDDEN", message: "Only the person who owns this case can delete it or what is in it." });
}

type CaseAccessOptions = {
  /**
   * Input names that point at something kept inside a case. A case number
   * from a table with its own numbering is named here too.
   */
  records?: Record<string, CaseRecordKind>;
  /**
   * What an absent case number means. "refuse" (the default) is right when
   * the answer would then cover everyone's cases. "allow" is only for tools
   * that touch no case at all without one.
   */
  without_case?: "refuse" | "allow";
};

/** Lets the router test see which procedures carry this check, and what it asks. */
export const CASE_ACCESS_STEPS = new WeakMap<
  object,
  { access: CaseAccessLevel; records: Record<string, CaseRecordKind>; without_case: "refuse" | "allow" }
>();

export function case_access(access: CaseAccessLevel, options: CaseAccessOptions = {}) {
  const { records = {}, without_case = "refuse" } = options;
  const check = middleware(async ({ ctx, input, next }) => {
    const user = ctx.user;
    if (!user) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    if (is_signed_in_admin(user)) return next();

    const fields = (input ?? {}) as Record<string, unknown>;
    const names_a_case = ["caseId", "case_id", ...Object.keys(records)].some((field) => fields[field] != null);
    if (!names_a_case) {
      if (without_case === "refuse") throw refused();
      return next();
    }
    if (is_public_read_operator(user)) throw refused();

    const case_ids = new Set<number>();

    for (const field of ["caseId", "case_id"]) {
      if (fields[field] == null || field in records) continue;
      const id = await case_number(fields[field]);
      if (id === null) throw refused();
      case_ids.add(id);
    }
    for (const [field, kind] of Object.entries(records)) {
      if (fields[field] == null) continue;
      const owner = await RECORD_OWNERS[kind](fields[field]);
      if (!owner) throw refused();
      const id = await case_number(owner.case_id);
      if (id !== null) case_ids.add(id);
      else if (owner.user_id == null || Number(owner.user_id) !== user.id) throw refused();
    }

    // A record named together with a case has to be from that case.
    if (case_ids.size > 1) throw refused();
    for (const id of case_ids) await require_case_access(user, id, access);
    return next();
  });
  for (const step of check._middlewares) CASE_ACCESS_STEPS.set(step, { access, records, without_case });
  return check;
}

/** For lists drawn from many cases: keeps the rows this person may open. */
export async function only_open_cases<T>(
  user: CaseUser,
  rows: readonly T[],
  case_id_of: (row: T) => unknown,
): Promise<T[]> {
  if (is_signed_in_admin(user)) return [...rows];
  if (is_public_read_operator(user)) return [];
  const numbered = await Promise.all(rows.map(async (row) => [row, await case_number(case_id_of(row))] as const));
  const ids = [...new Set(numbered.flatMap(([, id]) => (id === null ? [] : [id])))];
  if (ids.length === 0) return [];
  const [owned, shared]: [Array<{ id: number; user_id: number | null }>, Array<{ id: number; user_id: number }>] = await Promise.all([
    db.select({ id: cases.id, user_id: cases.userId }).from(cases).where(inArray(cases.id, ids)),
    db.select({ id: caseCollaborators.caseId, user_id: caseCollaborators.userId })
      .from(caseCollaborators).where(inArray(caseCollaborators.caseId, ids)),
  ]);
  const open = new Set([...owned, ...shared].filter((row) => row.user_id === user.id).map((row) => row.id));
  return numbered.filter(([, id]) => id !== null && open.has(id)).map(([row]) => row);
}

/** The same, for links that name a piece of evidence instead of its case. */
export async function only_open_evidence<T extends { evidenceId: unknown }>(
  user: CaseUser,
  links: readonly T[],
): Promise<T[]> {
  if (is_signed_in_admin(user) || links.length === 0) return [...links];
  const evidence_ids = [...new Set(links.map((link) => String(link.evidenceId)))];
  const items: Array<{ id: unknown; case_id: unknown }> = await db
    .select({ id: sql`evidence_items.id::text`, case_id: sql`evidence_items.case_id` })
    .from(sql`public.evidence_items`)
    .where(inArray(sql`evidence_items.id::text`, evidence_ids));
  const case_of = new Map(items.map((item) => [String(item.id), item.case_id]));
  return only_open_cases(user, links, (link) => case_of.get(String(link.evidenceId)));
}
