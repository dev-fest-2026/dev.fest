import {
  perceptionModelSchema,
  type PerceptionModelOutput,
  type StepMemory,
} from '@guidelens/shared';
import type {
  GeminiService,
  StructuredResult,
} from '../gemini/gemini.service.js';
import {
  imagePart,
  visionParts,
  type VisionImage,
  type VisionStep,
} from '../vision/vision-input.js';
import { OBSERVE_SYSTEM_INSTRUCTION, observeContextText } from './prompts.js';

/** An earlier keyframe since the last observation and how long before the current frame it was taken. */
export interface EarlierFrame {
  image: VisionImage;
  secondsAgo: number;
}

/**
 * One observation of one live frame. The previous observation goes in as text (state changes
 * = recognised actions); earlier keyframes since then, if any, go in as images right before the
 * current frame, so the action between two looks is visible. One call either way. decide() validates.
 */
export function analyseFrame(
  gemini: Pick<GeminiService, 'generateStructured'>,
  step: VisionStep,
  frame: VisionImage,
  references: VisionImage[],
  memory: StepMemory | null,
  earlier: EarlierFrame[] = [],
): Promise<StructuredResult<PerceptionModelOutput>> {
  const previous = memory?.stepId === step.id ? memory : null;
  const parts = visionParts(
    observeContextText(step, previous),
    references,
    frame,
    'Current camera frame (judge this one; put boxes on this one):',
  );
  // Oldest first, inserted before the current frame's label and image.
  const ordered = [...earlier].sort((a, b) => b.secondsAgo - a.secondsAgo);
  parts.splice(
    parts.length - 2,
    0,
    ...ordered.flatMap((e, i) => [
      {
        text: `Earlier frame ${i + 1} of ${ordered.length}, ${e.secondsAgo.toFixed(1)} s before the current frame (evidence of the action only):`,
      },
      imagePart(e.image),
    ]),
  );
  return gemini.generateStructured({
    job: 'observe',
    systemInstruction: OBSERVE_SYSTEM_INSTRUCTION,
    parts,
    schema: perceptionModelSchema,
    temperature: 0,
    timeoutMs: 20_000,
  });
}
