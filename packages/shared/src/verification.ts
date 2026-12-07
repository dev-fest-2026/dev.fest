import { z } from "zod";
import { CHECK_RESULTS, VERIFY_OUTCOMES } from "./enums.js";
import { attemptSchema } from "./attempts.js";

/**
 * Formal step verification (docs/ARCHITECTURE.md §6.4, §7.5–7.6). Checks the latest photo the
 * person submitted for the current step. Only an APPROVED outcome approves the step and advances.
 */
export const verifyStepSchema = z.object({
  stepId: z.uuid(),
  /** Manual checks (m1, m2… from the step context) the person confirms they did. */
  confirmedManualChecks: z
    .array(z.string().regex(/^m\d+$/))
    .max(20)
    .default([]),
});
export type VerifyStepInput = z.infer<typeof verifyStepSchema>;

export const checkVerdictSchema = z.object({
  criterionId: z.string(),
  result: z.enum(CHECK_RESULTS),
  evidence: z.string(),
  confidence: z.number().min(0).max(1),
});
export type CheckVerdict = z.infer<typeof checkVerdictSchema>;

/** Gemini's answer for one photo. Validated again by the rule engine (ids, coverage). */
export const verificationModelSchema = z.object({
  checks: z
    .array(
      z.object({
        criterionId: z
          .string()
          .describe("The criterion id exactly as given (c1, c2…)."),
        result: z.enum(CHECK_RESULTS),
        evidence: z
          .string()
          .describe("What is visible in the photo that supports this result."),
        confidence: z
          .number()
          .min(0)
          .max(1)
          .describe("0 to 1: how clearly the photo shows it."),
      }),
    )
    .describe("One entry per criterion, in the order given."),
  correctiveInstruction: z
    .string()
    .nullable()
    .describe(
      "If any criterion fails: one short instruction that fixes it. Otherwise null.",
    ),
});
export type VerificationModelOutput = z.infer<typeof verificationModelSchema>;

export const verificationResultSchema = z.object({
  stepId: z.uuid(),
  outcome: z.enum(VERIFY_OUTCOMES),
  /** One per criterion of the step (missing model answers become UNCERTAIN). Empty when no photo was checked. */
  checks: z.array(checkVerdictSchema),
  /** What to tell the person: the fix, the view to show, or the checks to confirm. */
  message: z.string(),
  /** Manual checks still to confirm (NEEDS_CONFIRMATION). */
  unconfirmedManualChecks: z.array(z.string()),
  /** The attempt after the decision (current step advanced when APPROVED). */
  attempt: attemptSchema,
});
export type VerificationResult = z.infer<typeof verificationResultSchema>;
