import { z } from "zod";
import { CRITERION_STATUSES, OBSERVATION_PHASES, OBSERVE_TRIGGERS } from "./enums.js";
import { stepMemorySchema } from "./perception.js";

/**
 * EXPERIMENT (experiment/gemini-live-perception): Gemini Live as the observer. The browser holds one
 * Live session per attempt (ephemeral token, config locked by the API); each report it receives is
 * posted here, validated and run through the same decide() as /observe. Advisory only.
 */
export const OBSERVER_MODES = ["heartbeat", "live", "shadow"] as const;
export type ObserverMode = (typeof OBSERVER_MODES)[number];

/** Ephemeral token for one Live session; the API key never reaches the browser. */
export const liveSessionSchema = z.object({
  token: z.string(),
  model: z.string(),
  /** WebSocket URL without the token. */
  url: z.string(),
  expiresAt: z.string(),
});
export type LiveSession = z.infer<typeof liveSessionSchema>;

/** The current step as text, sent into a running session when the step changes. */
export const liveContextSchema = z.object({ stepId: z.string(), text: z.string() });
export type LiveContext = z.infer<typeof liveContextSchema>;

/** The heartbeat observer's answer for the same frame (shadow mode), logged next to the Live one. */
export const shadowOfSchema = z.object({
  phase: z.enum(OBSERVATION_PHASES),
  change: z.string().nullable(),
  observedState: z.string().max(500),
  criteria: z.record(z.string(), z.enum(CRITERION_STATUSES)),
  latencyMs: z.number().int().min(0),
});

export const liveReportInputSchema = z.object({
  stepId: z.uuid(),
  /** Arguments of the report_observation call, unvalidated: the API validates them. */
  report: z.unknown(),
  memory: stepMemorySchema.nullable().default(null),
  trigger: z.enum(OBSERVE_TRIGGERS).default("MANUAL"),
  moving: z.boolean().default(false),
  mode: z.enum(["live", "shadow"]),
  /** Measured in the browser, from "Report now." to the function call. */
  latencyMs: z.number().int().min(0),
  /** Frames sent into the session since the previous report (stream density). */
  framesSent: z.number().int().min(0).default(0),
  /** Session token count at this report, when the server sent usage. */
  totalTokens: z.number().int().min(0).nullable().default(null),
  /** When the frame was taken (the report may be posted much later in shadow mode). */
  capturedAt: z.iso.datetime().optional(),
  shadowOf: shadowOfSchema.nullable().default(null),
});
export type LiveReportInput = z.infer<typeof liveReportInputSchema>;

/** A client-side observer event (disconnect, timeout, rejected report), for the API log. */
export const liveEventSchema = z.object({ event: z.string().min(1).max(60), detail: z.string().max(500) });
export type LiveEvent = z.infer<typeof liveEventSchema>;
