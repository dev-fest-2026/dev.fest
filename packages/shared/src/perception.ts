import { z } from "zod";
import {
  CRITERION_STATUSES,
  MISTAKE_KINDS,
  OBSERVATION_PHASES,
  OBSERVE_TRIGGERS,
} from "./enums.js";

/**
 * Visual perception for the heartbeat (`POST /attempts/:id/observe`, docs/ARCHITECTURE.md §6.3,
 * §7.5). Advisory only: it tells incomplete work from real mistakes and suggests when to verify,
 * but it never approves or advances a step — that is verification's job.
 */

/** Box in the analysed frame: [ymin, xmin, ymax, xmax], integers 0–1000. Advisory UI only. */
export const box2dSchema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);

/** The movement a guidance arrow shows (docs/spatial-guidance). Task-agnostic. */
export const GUIDE_MOTIONS = [
  "RAISE",
  "LOWER",
  "MOVE",
  "PUSH",
  "PULL",
  "PRESS",
  "ROTATE_CW",
  "ROTATE_CCW",
  "NONE",
] as const;
export type GuideMotion = (typeof GUIDE_MOTIONS)[number];

/** A part on screen and the movement it needs (model answer side). */
const spatialPartModelSchema = z.object({
  target: z
    .string()
    .describe(
      "The part, named as it looks (e.g. 'index finger', 'left side panel').",
    ),
  point: z
    .array(z.number())
    .nullable()
    .describe("[y, x] 0-1000 on the part itself, not a box corner."),
  box2d: z
    .array(z.number())
    .nullable()
    .describe("[ymin, xmin, ymax, xmax] 0-1000, tight around this part only, not its neighbours."),
  motion: z.enum(GUIDE_MOTIONS).describe("The movement the part needs."),
  goal: z
    .array(z.number())
    .nullable()
    .describe(
      "[y, x] 0-1000 where the part's point should end up (RAISE, LOWER, MOVE, PUSH, PULL); otherwise null.",
    ),
});

/** Gemini's answer for one frame (Gemini JSON-Schema subset). The server validates it (decide.ts). */
export const perceptionModelSchema = z.object({
  visibility: z
    .enum(["GOOD", "PARTIAL", "POOR"])
    .describe("How well the frame shows the work area."),
  objects: z
    .array(
      z.object({
        label: z
          .string()
          .describe("One of the required objects, exactly as given."),
        presence: z
          .enum(["PRESENT", "ABSENT", "NOT_VISIBLE"])
          .describe("NOT_VISIBLE = hidden or out of frame, not proven absent."),
        box2d: z
          .array(z.number())
          .nullable()
          .describe(
            "[ymin, xmin, ymax, xmax] 0-1000 in the current frame, or null.",
          ),
      }),
    )
    .describe("Each required object of the step."),
  criteria: z
    .array(
      z.object({
        criterionId: z
          .string()
          .describe("The criterion id exactly as given (c1, c2…)."),
        status: z.enum(CRITERION_STATUSES),
        evidence: z
          .string()
          .describe("What is visible that supports this status."),
      }),
    )
    .describe("One entry per criterion."),
  activity: z
    .enum(["IDLE", "WORKING", "UNKNOWN"])
    .describe("WORKING = hands visibly doing the step now."),
  stepStarted: z
    .boolean()
    .describe(
      "true if this step's own action has begun: the scene has moved on from the previous step's result.",
    ),
  observedState: z
    .string()
    .describe("One sentence: the current visible state of the work."),
  change: z
    .string()
    .nullable()
    .describe(
      "What changed since the previous observation (the action done), or null if nothing or no previous.",
    ),
  mistake: z
    .object({
      kind: z.enum(MISTAKE_KINDS),
      mistakeId: z
        .string()
        .nullable()
        .describe(
          "For KNOWN: the common mistake id (x1, x2…). Otherwise null.",
        ),
      evidence: z.string().describe("What is visible that proves the mistake."),
      certainty: z.enum(["CLEAR", "POSSIBLE"]),
      correction: z.string().describe("One short instruction that fixes it."),
      where: spatialPartModelSchema
        .nullable()
        .optional()
        .describe(
          "The part that is wrong and the movement that fixes it, for a red marker on screen. null if you cannot locate it.",
        ),
    })
    .nullable()
    .describe(
      "Only an actual mistake. Unfinished work is not a mistake: use null.",
    ),
  viewRequest: z
    .string()
    .nullable()
    .describe("If the view is not good enough: what to show. Otherwise null."),
  guide: spatialPartModelSchema
    .extend({
      certainty: z
        .enum(["CLEAR", "POSSIBLE"])
        .describe(
          "CLEAR only if this part cannot be confused with a similar part next to it (e.g. the only mug, a uniquely shaped panel). POSSIBLE if it is one of several similar parts side by side (fingers, a row of identical screws) or partly hidden.",
        )
        // Optional so an answer without it still parses; unknown counts as POSSIBLE.
        .optional(),
    })
    .nullable()
    .optional()
    .describe(
      "Where and how to act next, for an arrow on screen. null if the step's result is reached, the target is not clearly visible, or you are not sure which part it is.",
    ),
});
export type PerceptionModelOutput = z.infer<typeof perceptionModelSchema>;

/**
 * A look has two stages (docs/spatial-guidance §20). Stage 1 sees the frame but not the step: it
 * reports each part's visible state, evidence first, so an expected result cannot turn into a seen
 * one. Stage 2 judges the step from that report as text, without the image. The server merges both
 * into a PerceptionModelOutput, so decide() and the client are unchanged.
 */
export const partsReportSchema = z.object({
  visibility: perceptionModelSchema.shape.visibility,
  activity: perceptionModelSchema.shape.activity,
  objects: perceptionModelSchema.shape.objects,
  parts: z
    .array(
      z.object({
        object: z.string().describe("The required object it belongs to, exactly as given."),
        part: z
          .string()
          .describe("Its name; similar parts side by side by anatomy or order (e.g. 'ring finger', 'second screw from the top')."),
        evidence: z.string().describe("Where it is in the frame and what is visible. Written before the state."),
        state: z.string().describe("Its visible state in one or two plain words (e.g. extended, folded, open, attached, loose)."),
        sure: z.boolean().describe("false if hidden, blurred, or it could be a neighbouring similar part."),
        point: z.array(z.number()).nullable().describe("[y, x] 0-1000 on the part itself, not a box corner."),
        box2d: z.array(z.number()).nullable().describe("[ymin, xmin, ymax, xmax] 0-1000, tight around this part only."),
      }),
    )
    .describe("Every distinct part of each visible required object whose state can change."),
  change: z
    .string()
    .nullable()
    .describe("The action visible across the earlier frames and the current frame, or null if none or no earlier frames."),
});
export type PartsReport = z.infer<typeof partsReportSchema>;

/** A part from the part report and the movement it needs (stage 2 names it; the server places it). */
const partActionSchema = z.object({
  target: z.string().describe("A part exactly as named in the part report, or a required object."),
  motion: z.enum(GUIDE_MOTIONS).describe("The movement it needs."),
});

/** Stage 2: the step judged from the part report alone (no image). */
export const judgeModelSchema = z.object({
  partChecks: z
    .array(
      z.object({
        part: z.string().describe("A part exactly as named in the report."),
        status: z
          .enum(["OK", "TODO", "WRONG"])
          .describe("OK = as this step needs it now; TODO = this step's own action, not done yet; WRONG = in a state this step does not allow."),
        motion: z.enum(GUIDE_MOTIONS).describe("For TODO or WRONG: the movement that puts it right; otherwise NONE."),
      }),
    )
    .describe("One entry for EVERY part in the report, judged one by one before the criteria."),
  criteria: perceptionModelSchema.shape.criteria,
  stepStarted: perceptionModelSchema.shape.stepStarted,
  mistake: perceptionModelSchema.shape.mistake
    .unwrap()
    .omit({ where: true })
    .nullable()
    .describe("Only an actual mistake. Unfinished work is not a mistake: use null."),
  viewRequest: perceptionModelSchema.shape.viewRequest,
  guide: partActionSchema
    .nullable()
    .describe("The one part to act on next, or null if the result is reached or that part is not in the report."),
});
export type JudgeModelOutput = z.infer<typeof judgeModelSchema>;

/**
 * What the heartbeat remembers about the current step between observations. Small, sent as text
 * to the model (action recognition from state changes) and used to confirm a finding over
 * consecutive frames. The server returns the updated memory; the client sends it back next time.
 * A forged memory can only change hints, never progression.
 */
export const stepMemorySchema = z.object({
  stepId: z.string().max(64),
  observations: z.number().int().min(0),
  lastState: z.string().max(300),
  lastCriteria: z.record(z.string(), z.enum(CRITERION_STATUSES)),
  /** The candidate finding seen in a row (e.g. KNOWN:x1, VIOLATED:c2, READY, UNSEEN, IDLE). */
  streak: z
    .object({
      key: z.string().max(80),
      count: z.number().int().min(1),
      /** The finding reached its threshold and was said; it is not said again while it lasts. */
      confirmed: z.boolean().default(false),
    })
    .nullable(),
});
export type StepMemory = z.infer<typeof stepMemorySchema>;

/** A located part and the movement it needs, as kept by decide() (always drawable). */
export const spatialPartSchema = z.object({
  target: z.string(),
  box2d: box2dSchema,
  point: z.tuple([z.number(), z.number()]),
  motion: z.enum(GUIDE_MOTIONS),
  goal: z.tuple([z.number(), z.number()]).nullable(),
});
export type SpatialPart = z.infer<typeof spatialPartSchema>;

export const observationResultSchema = z.object({
  stepId: z.string(),
  phase: z.enum(OBSERVATION_PHASES),
  /** Something to say or show. Only set on the observation that confirms a finding, so it is not repeated. */
  message: z.string().nullable(),
  highlights: z.array(z.object({ label: z.string(), box2d: box2dSchema })),
  mistake: z
    .object({
      kind: z.enum(MISTAKE_KINDS),
      mistakeId: z.string().nullable(),
      evidence: z.string(),
      /** The wrong part and the movement that fixes it (advisory, for a red marker), or null. */
      where: spatialPartSchema.nullable(),
    })
    .nullable(),
  observedState: z.string(),
  /** The action recognised since the previous observation, if any. */
  change: z.string().nullable(),
  /**
   * Where and how to act next (spatial guidance, advisory): only while the step is not started or in
   * progress, with a valid box on the target part. Drawing it never approves or advances anything.
   */
  /** certainty CLEAR: the part cannot be confused with a similar neighbour, so it may be drawn after one look. */
  guide: spatialPartSchema.extend({ certainty: z.enum(["CLEAR", "POSSIBLE"]) }).nullable(),
  memory: stepMemorySchema,
});
export type ObservationResult = z.infer<typeof observationResultSchema>;

/** Largest live frame accepted by /observe (decoded JPEG bytes). The client sends ~640 px frames. */
export const OBSERVE_FRAME_MAX_BYTES = 1_000_000;

/** At most this many earlier frames go with one observation (the evidence buffer's size). */
export const OBSERVE_HISTORY_MAX = 4;
/** Largest earlier frame (decoded JPEG bytes). The client sends ~480 px keyframes. */
export const OBSERVE_HISTORY_FRAME_MAX_BYTES = 150_000;

/** An earlier keyframe taken since the last observation, while the model was busy or held back. */
export const previousFrameSchema = z.object({
  /** Base64 JPEG without a data: prefix. */
  frame: z
    .string()
    .min(100)
    .max(Math.ceil((OBSERVE_HISTORY_FRAME_MAX_BYTES * 4) / 3)),
  /** How long before the current frame it was taken. */
  secondsAgo: z.number().min(0).max(600),
});
export type PreviousFrame = z.infer<typeof previousFrameSchema>;

/** One heartbeat tick: a live frame of the current step (base64 JPEG, not stored) and the memory. */
export const observeStepSchema = z.object({
  stepId: z.uuid(),
  /** Base64 JPEG without a data: prefix. */
  frame: z
    .string()
    .min(100)
    .max(Math.ceil((OBSERVE_FRAME_MAX_BYTES * 4) / 3)),
  memory: stepMemorySchema.nullable().default(null),
  /** Why the client looked (logged; lets a run be audited request by request). */
  trigger: z.enum(OBSERVE_TRIGGERS).default("MANUAL"),
  /** The scene was still moving: a mistake seen in this frame needs one more confirming look. */
  moving: z.boolean().default(false),
  /**
   * Optional earlier frames since the last observation, oldest first, so the model can recognise
   * the action that happened between looks. Evidence only: boxes are about the current frame.
   */
  previousFrames: z
    .array(previousFrameSchema)
    .max(OBSERVE_HISTORY_MAX)
    .default([]),
});
export type ObserveStepInput = z.infer<typeof observeStepSchema>;

/** Gemini requests made by this API process (all jobs, retries and fallbacks included). */
export const aiUsageSchema = z.object({
  used: z.number().int(),
  /** null = no budget set (GEMINI_CALL_BUDGET). */
  limit: z.number().int().nullable(),
  remaining: z.number().int().nullable(),
  /** Requests kept for verification: observation stops when only these are left. */
  verifyReserve: z.number().int(),
});
export type AiUsage = z.infer<typeof aiUsageSchema>;
