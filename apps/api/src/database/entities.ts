import { Attempt } from '../attempts/attempt.entity.js';
import { StepSubmission } from '../attempts/step-submission.entity.js';
import { UserSession } from '../auth/user-session.entity.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { TaskVersion } from '../tasks/task-version.entity.js';
import { Task } from '../tasks/task.entity.js';
import { User } from '../users/user.entity.js';

/** Every entity, listed explicitly so it works from both src (tests) and dist (runtime/CLI). */
export const ENTITIES = [
  User,
  UserSession,
  Task,
  TaskStep,
  TaskVersion,
  StepMedia,
  MediaAsset,
  Attempt,
  StepSubmission,
];
