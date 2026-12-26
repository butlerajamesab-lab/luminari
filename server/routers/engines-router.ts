/**
 * Unified Router for the Luminari Engines.
 *
 * The Systemic Harm Index and Global Systemic Harm Map sub-routers
 * were removed with their Mission Control panels in the Gate A
 * removal (2026-11-19).
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { publicProcedure, protectedProcedure, router, adminProcedure } from "../_core/trpc";
import { case_access } from "../_core/case-access";
import { ENV } from "../_core/env";
import { withEngineTracking, ENGINE_IDS } from "../engine-entrypoint-wrapper";

// Engine imports
import { runLitigationCorrelation, getEntityLitigationMatches, getLitigationCorrelationSummary } from "../engines/litigation-correlation-service";
import { generateRiskForecasts, getRiskForecastSummary } from "../engines/risk-forecast-service";
import { startIntakeSession, getIntakeSession, getUserSessions, getClarifyingQuestions, getEvidenceGuidance } from "../engines/problem-interpreter-service";
import { generateShareableLink, accessSharedCase, getCaseShareLinks, revokeShareableLink, getShareAnalytics } from "../engines/case-link-service";
import { findMatchingAttorneys, addAttorney, getAttorneyRegistry, recordOutcome, getMatchAnalytics } from "../engines/attorney-match-service";

export const enginesRouter = router({
  // ─── Engine 2: Litigation Correlation ───
  litigation: router({
    runCorrelation: adminProcedure.mutation(async () => {
      return withEngineTracking({ engineId: ENGINE_IDS.LITIGATION_CORRELATION, caseId: 0 }, async () => {
        return await runLitigationCorrelation();
      });
    }),
    getEntityMatches: protectedProcedure
      .input(z.object({ entityName: z.string() }))
      .query(async ({ input }) => {
        return await getEntityLitigationMatches(input.entityName);
      }),
    getSummary: protectedProcedure.query(async () => {
      return await getLitigationCorrelationSummary();
    }),
  }),

  // ─── Engine 3: Systemic Risk Forecast ───
  riskForecast: router({
    generate: adminProcedure
      .input(z.object({ horizonDays: z.number().default(30) }).optional())
      .mutation(async ({ input }) => {
        return withEngineTracking({ engineId: ENGINE_IDS.RISK_FORECAST, caseId: 0 }, async () => {
          return await generateRiskForecasts(input?.horizonDays ?? 30);
        });
      }),
    getSummary: protectedProcedure.query(async () => {
      return await getRiskForecastSummary();
    }),
  }),

  // ─── Engine 5: Problem Interpreter / Front Door ───
  interpreter: router({
    startSession: protectedProcedure
      .input(z.object({ story: z.string().min(10) }))
      .mutation(async ({ ctx, input }) => {
        return withEngineTracking({ engineId: ENGINE_IDS.PROBLEM_INTERPRETER, caseId: 0, userId: ctx.user?.id }, async () => {
          return await startIntakeSession(ctx.user.id, input.story);
        });
      }),
    getSession: protectedProcedure
      .input(z.object({ sessionId: z.number() }))
      .use(case_access("read", { records: { sessionId: "intake_story" } }))
      .query(async ({ input }) => {
        return await getIntakeSession(input.sessionId);
      }),
    getMySessions: protectedProcedure.query(async ({ ctx }) => {
      return await getUserSessions(ctx.user.id);
    }),
    getClarifyingQuestions: protectedProcedure
      .input(z.object({ claimType: z.string() }))
      .query(async ({ input }) => {
        return await getClarifyingQuestions(input.claimType);
      }),
    getEvidenceGuidance: protectedProcedure
      .input(z.object({ claimType: z.string() }))
      .query(async ({ input }) => {
        return await getEvidenceGuidance(input.claimType);
      }),
  }),

  // ─── Engine 6: Case Link / Shareable Case ───
  caseLink: router({
    generate: protectedProcedure
      .input(z.object({
        caseId: z.number(),
        accessLevel: z.string().default("summary"),
        expiresInDays: z.number().nullable().default(30),
        permissions: z.object({
          allowEvidence: z.boolean().default(false),
          allowNames: z.boolean().default(true),
          allowFinancials: z.boolean().default(false),
          allowDocuments: z.boolean().default(false),
          allowPatternLinks: z.boolean().default(true),
        }).optional(),
      }))
      .use(case_access("owner"))
      .mutation(async ({ ctx, input }) => {
        if (!ENV.collaborationEnabled) throw new TRPCError({ code: "FORBIDDEN", message: "Sharing a case isn't open yet, so no link was made." });
        return withEngineTracking({ engineId: ENGINE_IDS.CASE_LINK, caseId: input.caseId, userId: ctx.user?.id }, async () => {
          return await generateShareableLink(
            input.caseId, ctx.user.id, input.accessLevel, input.expiresInDays, input.permissions
          );
        });
      }),
    access: publicProcedure
      .input(z.object({ token: z.string() }))
      .query(async ({ input, ctx }) => {
        // The same words as for a link that was never made.
        if (!ENV.collaborationEnabled) return { error: "Invalid or expired link" };
        const ip = ctx.req?.ip || null;
        const ua = ctx.req?.headers?.["user-agent"] || null;
        return await accessSharedCase(input.token, ip, ua);
      }),
    getCaseLinks: protectedProcedure
      .input(z.object({ caseId: z.number() }))
      .use(case_access("owner"))
      .query(async ({ input }) => {
        return await getCaseShareLinks(input.caseId);
      }),
    revoke: protectedProcedure
      .input(z.object({ linkId: z.number() }))
      .use(case_access("owner", { records: { linkId: "share_link" } }))
      .mutation(async ({ input }) => {
        return withEngineTracking({ engineId: ENGINE_IDS.CASE_LINK, caseId: 0 }, async () => {
          return await revokeShareableLink(input.linkId);
        });
      }),
    getAnalytics: protectedProcedure
      .input(z.object({ caseId: z.number() }))
      .use(case_access("owner"))
      .query(async ({ input }) => {
        return await getShareAnalytics(input.caseId);
      }),
  }),

  // ─── Engine 7: Attorney Match ───
  attorneyMatch: router({
    findMatches: protectedProcedure
      .input(z.object({
        caseId: z.number(),
        claimType: z.string(),
        jurisdiction: z.string(),
        estimatedDamages: z.number().optional(),
        needsContingency: z.boolean().optional(),
        needsProBono: z.boolean().optional(),
      }))
      .use(case_access("read"))
      .mutation(async ({ input }) => {
        return withEngineTracking({ engineId: ENGINE_IDS.ATTORNEY_MATCH, caseId: input.caseId }, async () => {
          return await findMatchingAttorneys(input);
        });
      }),
    addAttorney: adminProcedure
      .input(z.object({
        name: z.string(),
        firmName: z.string().nullable().optional(),
        barNumber: z.string().nullable().optional(),
        jurisdiction: z.string().nullable().optional(),
        practiceAreas: z.array(z.string()).default([]),
        yearsExperience: z.number().default(0),
        acceptsContingency: z.boolean().default(false),
        acceptsProBono: z.boolean().default(false),
        acceptsNewClients: z.boolean().default(true),
        contactEmail: z.string().nullable().optional(),
        website: z.string().nullable().optional(),
      }))
      .mutation(async ({ input }) => {
        return withEngineTracking({ engineId: ENGINE_IDS.ATTORNEY_MATCH, caseId: 0 }, async () => {
          return await addAttorney({
            ...input,
            firmName: input.firmName ?? null,
            barNumber: input.barNumber ?? null,
            jurisdiction: input.jurisdiction ?? null,
            contactEmail: input.contactEmail ?? null,
            website: input.website ?? null,
          });
        });
      }),
    getRegistry: protectedProcedure.query(async () => {
      return await getAttorneyRegistry();
    }),
    recordOutcome: protectedProcedure
      .input(z.object({
        caseId: z.number(),
        attorneyId: z.number(),
        contactMade: z.boolean().optional(),
        representationAccepted: z.boolean().optional(),
        representationDeclined: z.boolean().optional(),
        caseResult: z.string().optional(),
        settlementAmount: z.number().optional(),
      }))
      .use(case_access("write"))
      .mutation(async ({ input }) => {
        return withEngineTracking({ engineId: ENGINE_IDS.ATTORNEY_MATCH, caseId: input.caseId }, async () => {
          await recordOutcome(input.caseId, input.attorneyId, input);
          return { success: true };
        });
      }),
    getAnalytics: protectedProcedure.query(async () => {
      return await getMatchAnalytics();
    }),
  }),
});
