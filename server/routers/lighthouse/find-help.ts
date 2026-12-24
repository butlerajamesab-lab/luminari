import { z } from "zod";
import { FIND_HELP_PROBLEM_KEYS } from "../../../shared/find-help";
import { publicProcedure, router } from "../../_core/trpc";
import { workflowJurisdictionCode } from "../../engines/intake-spine/source-workflow-registry";
import { find_checked_step_list } from "../../find-help";
import { match_story_to_find_help } from "../../story-find-help";

export const lighthouseFindHelpRouter = router({
  step_list: publicProcedure
    .input(z.object({
      problem: z.enum(FIND_HELP_PROBLEM_KEYS),
      state_code: z.string().length(2).refine(value => workflowJurisdictionCode(value) !== null, "Unknown state"),
    }))
    .query(({ input }) => find_checked_step_list(input.problem, input.state_code)),

  /** Reads a person's words for the Find Help problem they fit. Nothing is saved, and the answer doesn't repeat the words. */
  for_story: publicProcedure
    .input(z.object({ story: z.string().trim().min(1).max(20_000) }))
    .query(({ input }) => match_story_to_find_help([input.story])),
});
