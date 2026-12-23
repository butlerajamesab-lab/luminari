import { z } from "zod";
import { FIND_HELP_PROBLEM_KEYS } from "../../../shared/find-help";
import { publicProcedure, router } from "../../_core/trpc";
import { getPool } from "../../db";
import { workflowJurisdictionCode } from "../../engines/intake-spine/source-workflow-registry";
import { find_checked_step_list } from "../../find-help";

export const lighthouseFindHelpRouter = router({
  step_list: publicProcedure
    .input(z.object({
      problem: z.enum(FIND_HELP_PROBLEM_KEYS),
      state_code: z.string().length(2).refine(value => workflowJurisdictionCode(value) !== null, "Unknown state"),
    }))
    .query(({ input }) => find_checked_step_list(getPool(), input.problem, input.state_code)),
});
