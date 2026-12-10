import {
  verificationModelSchema,
  type VerificationModelOutput,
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
import { VERIFY_SYSTEM_INSTRUCTION, verifyContextText } from './prompts.js';

/** One strict Gemini check of a photo against the step's criteria. The rule engine decides. */
export function checkPhoto(
  gemini: Pick<GeminiService, 'generateStructured'>,
  step: VisionStep,
  photo: VisionImage,
  references: VisionImage[],
): Promise<StructuredResult<VerificationModelOutput>> {
  return gemini.generateStructured({
    job: 'verify',
    systemInstruction: VERIFY_SYSTEM_INSTRUCTION,
    parts: visionParts(
      verifyContextText(step),
      references,
      photo,
      'Photo to verify:',
    ),
    schema: verificationModelSchema,
    temperature: 0,
    // Per model: Flash answers in 6–10 s; a Flash call hanging for a minute (run 8: 66 s) now
    // hands over to the fallback model after 25 s.
    timeoutMs: 25_000,
  });
}
