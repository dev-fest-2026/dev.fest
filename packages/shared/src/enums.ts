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
