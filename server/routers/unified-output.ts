import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { case_access } from "../_core/case-access";
import { runRead } from "../lib/constitutional-enforce";

export const unifiedOutputRouter = router({
  getCaseUnifiedNodes: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  getCaseSummary: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  generateCaseBundle: protectedProcedure
    .input(z.object({ caseId: z.number() }))
    .use(case_access("read"))
    .query(async ({ input }) => {
      return await runRead(input.caseId);
    }),

  exportCaseBundle: protectedProcedure
    .input(z.object({ caseId: z.number(), format: z.enum(['pdf', 'json', 'html']) }))
    .use(case_access("read"))
    .mutation(async ({ input }) => {
      return { message: "Export through interpretation-service" };
    }),
});
