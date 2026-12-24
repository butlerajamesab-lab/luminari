/**
 * Meaning Layer Router
 * 
 * Signal/case context and impact analysis. Case context is for people who may
 * open the case; signal context names the cases that depend on it, so it is
 * for administrators.
 */

import { adminProcedure, protectedProcedure, router } from "../_core/trpc.ts";
import { case_access } from "../_core/case-access";
import { z } from "zod";
import {
  getSignalContext,
  getCaseContext,
  getSignalImpactAnalysis,
  getCaseHealth,
} from "../meaning-layer-service.ts";

export const meaningLayerRouter = router({
  /**
   * Get full context for a signal
   * Shows which cases depend on it and what governance affects it
   */
  getSignalContext: adminProcedure
    .input(z.object({ signalId: z.number() }))
    .query(async ({ input }) => {
      return await getSignalContext(input.signalId);
    }),

  /**
   * Get full context for a case
   * Shows which signals it depends on and what governance affects it
   */
  getCaseContext: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await getCaseContext(input.caseId);
    }),

  /**
   * Get impact analysis: what happens if we disable this signal?
   */
  getSignalImpactAnalysis: adminProcedure
    .input(z.object({ signalId: z.number() }))
    .query(async ({ input }) => {
      return await getSignalImpactAnalysis(input.signalId);
    }),

  /**
   * Get case health: are all dependent signals active?
   */
  getCaseHealth: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await getCaseHealth(input.caseId);
    }),
});
