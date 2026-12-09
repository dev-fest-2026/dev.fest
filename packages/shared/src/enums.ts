/** Every status/role the database stores, as const tuples so Zod, TypeORM and the UI share one list. */

export const USER_ROLES = ['admin', 'instructor', 'intern'] as const;
export type UserRole = (typeof USER_ROLES)[number];
/** Roles that manage guides and review intern work. */
export const STAFF_ROLES = ['admin', 'instructor'] as const satisfies readonly UserRole[];

export const TASK_STATUSES = ['draft', 'published', 'archived'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const MEDIA_KINDS = ['image', 'video', 'pdf'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
/** Kinds that can be step reference media or intern evidence (a PDF is only ever a source manual). */
export const VISUAL_MEDIA_KINDS = ['image', 'video'] as const satisfies readonly MediaKind[];

/** pending = stored, checks not finished; ready = passed checks; rejected = failed checks. */
export const MEDIA_STATUSES = ['pending', 'ready', 'rejected'] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export const ATTEMPT_STATUSES = ['in_progress', 'completed', 'abandoned'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const SUBMISSION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

/** Knowledge ingestion of a source manual into a task: idle until the first generation. */
export const INGESTION_STATUSES = ['processing', 'ready', 'failed'] as const;
export type IngestionStatus = (typeof INGESTION_STATUSES)[number];

/** What a verification criterion checks. One criterion = one observable statement. */
export const CRITERION_TYPES = ['object', 'quantity', 'position', 'orientation', 'sequence', 'outcome'] as const;
export type CriterionType = (typeof CRITERION_TYPES)[number];

/** blocking = must be fixed before publishing; warning = review it, publishing allowed. */
export const ISSUE_SEVERITIES = ['blocking', 'warning'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

/** Verification: the model's verdict on one criterion in one photo (docs/ARCHITECTURE.md §7.5). */
export const CHECK_RESULTS = ['PASS', 'FAIL', 'UNCERTAIN'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];

/** Verification: the rule engine's outcome for a step (docs/ARCHITECTURE.md §7.6). Only APPROVED advances. */
export const VERIFY_OUTCOMES = ['APPROVED', 'REJECTED', 'NEEDS_CONFIRMATION', 'INSUFFICIENT_EVIDENCE'] as const;
export type VerifyOutcome = (typeof VERIFY_OUTCOMES)[number];

/**
 * Observation: where one criterion stands in a live frame. NOT_YET (not reached, nothing wrong)
 * is deliberately separate from VIOLATED (a state that continuing will not fix).
 */
export const CRITERION_STATUSES = ['SATISFIED', 'NOT_YET', 'VIOLATED', 'NOT_VISIBLE'] as const;
export type CriterionStatus = (typeof CRITERION_STATUSES)[number];

/** Observation: where the person is in the current step. Advisory only; never approves. */
export const OBSERVATION_PHASES = ['NOT_STARTED', 'IN_PROGRESS', 'MISTAKE', 'UNCERTAIN', 'READY_TO_VERIFY'] as const;
export type ObservationPhase = (typeof OBSERVATION_PHASES)[number];

/**
 * Why the live heartbeat asked for an observation: CHANGE = the picture changed and settled;
 * CONFIRM = a mistake seen once needs another look; PERIODIC = nothing seen for a while;
 * MOVING = the scene keeps moving, so a look is taken anyway; MANUAL = the person asked.
 */
// START: the first look of a new step (its guidance should not wait for the normal gap).
export const OBSERVE_TRIGGERS = ['CHANGE', 'CONFIRM', 'PERIODIC', 'MOVING', 'MANUAL', 'START'] as const;
export type ObserveTrigger = (typeof OBSERVE_TRIGGERS)[number];

/** KNOWN = one of the step's common mistakes; PREMATURE = a later step's action already done. */
export const MISTAKE_KINDS = ['KNOWN', 'UNEXPECTED', 'PREMATURE'] as const;
export type MistakeKind = (typeof MISTAKE_KINDS)[number];
