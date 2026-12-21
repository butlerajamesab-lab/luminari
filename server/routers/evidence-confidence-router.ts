import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  check_evidence_against_rule,
  getEvidenceConfidenceDashboard,
  getAvailableClaimTypes,
  getEvidenceRuleDetail,
} from "../evidence-confidence-engine-service";

const evidenceItemSchema = z.object({
  type: z.string(),
  description: z.string().optional(),
  source: z.enum(["first_party", "third_party", "government", "employer", "other"]).optional(),
  has_contradictions: z.boolean().optional(),
  corroborated: z.boolean().optional(),
});

export const evidenceConfidenceRouter = router({
  // Evidence checklist against the claim type's rule. No score, grade,
  // legal path or remedy grade (no confidence scores).
  analyze: protectedProcedure
    .input(z.object({
      claim_type: z.string(),
      evidence: z.array(evidenceItemSchema),
    }))
    .mutation(async ({ input }) => {
      return check_evidence_against_rule(input.claim_type, input.evidence);
    }),

  // Dashboard
  dashboard: protectedProcedure.query(async () => {
    return getEvidenceConfidenceDashboard();
  }),

  // Available claim types
  claimTypes: protectedProcedure.query(async () => {
    return getAvailableClaimTypes();
  }),

  // Rule detail
  ruleDetail: protectedProcedure
    .input(z.object({ claimType: z.string() }))
    .query(async ({ input }) => {
      return getEvidenceRuleDetail(input.claimType);
    }),
});
