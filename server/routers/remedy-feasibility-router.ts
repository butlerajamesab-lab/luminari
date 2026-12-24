import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { case_access } from "../_core/case-access";
import { runAction, runRead } from "../lib/constitutional-enforce";

const resourceProfileSchema = z.object({
  budget: z.number(),
  timeAvailableDays: z.number(),
  hasAttorney: z.boolean(),
  prerequisitesMet: z.array(z.string()),
});

export const remedyFeasibilityRouter = router({
  assess: protectedProcedure
    .input(z.object({
      strategyType: z.string(),
      resources: resourceProfileSchema,
      caseId: z.number(),
    }))
    .use(case_access("write"))
    .mutation(async ({ input }) => {
      return await runAction(input.caseId, "assessRemedyFeasibility", input);
    }),

  compare: protectedProcedure
    .input(z.object({
      strategyTypes: z.array(z.string()),
      resources: resourceProfileSchema,
      caseId: z.number(),
    }))
    .use(case_access("write"))
    .mutation(async ({ input }) => {
      return await runAction(input.caseId, "compareRemedyOptions", input);
    }),

  saveResult: protectedProcedure
    .input(z.object({
      caseId: z.number(),
      strategyType: z.string(),
      resources: resourceProfileSchema,
    }))
    .use(case_access("write"))
    .mutation(async ({ input }) => {
      return await runAction(input.caseId, "saveAssessmentResult", input);
    }),

  dashboard: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  availableStrategies: protectedProcedure
    .query(async () => {
      return { message: "Available strategies through interpretation-service" };
    }),

  strategyDetail: protectedProcedure
    .input(z.object({ strategyId: z.string(), caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  getRiskFactors: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  calculateSuccessProbability: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  compareFeasibility: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),
});
