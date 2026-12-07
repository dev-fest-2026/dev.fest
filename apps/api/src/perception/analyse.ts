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
  visionParts,
  type VisionImage,
  type VisionStep,
} from '../vision/vision-input.js';
import { OBSERVE_SYSTEM_INSTRUCTION, observeContextText } from './prompts.js';

/**
 * One observation of one live frame. The previous observation goes in as text (state changes
 * = recognised actions), so no second image and no extra call are needed. decide() validates.
 */
export function analyseFrame(
  gemini: Pick<GeminiService, 'generateStructured'>,
  step: VisionStep,
  frame: VisionImage,
  references: VisionImage[],
  memory: StepMemory | null,
): Promise<StructuredResult<PerceptionModelOutput>> {
  const previous = memory?.stepId === step.id ? memory : null;
  return gemini.generateStructured({
    job: 'observe',
    systemInstruction: OBSERVE_SYSTEM_INSTRUCTION,
    parts: visionParts(
      observeContextText(step, previous),
      references,
      frame,
      'Current camera frame (put boxes on this one):',
    ),
    schema: perceptionModelSchema,
    temperature: 0,
    timeoutMs: 20_000,
  });
}
