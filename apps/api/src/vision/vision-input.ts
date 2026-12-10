import type { Part } from '@google/genai';
import type { StepContext, VerificationCriterion } from '@guidelens/shared';

/**
 * The approved step as the vision prompts need it. Built from the attempt's StepContext in the
 * API, or from a hand-written fixture in scripts/eval-vision.mjs, so both test the same code.
 */
export interface VisionStep {
  id: string;
  title: string;
  instruction: string;
  expectedResult: string | null;
  requiredObjects: string[];
  criteria: VerificationCriterion[];
  commonMistakes: { id: string; text: string }[];
  previousStep: { title: string; expectedResult: string | null } | null;
  nextStep: { title: string; instruction: string } | null;
}

export interface VisionImage {
  bytes: Uint8Array;
  mimeType: string;
}

export function toVisionStep(context: StepContext): VisionStep | null {
  const step = context.step;
  if (!step) return null;
  return {
    id: step.id,
    title: step.title,
    instruction: step.instruction,
    expectedResult: step.expectedResult,
    requiredObjects: step.requiredObjects,
    criteria: step.verificationCriteria,
    commonMistakes: context.commonMistakes,
    previousStep: context.previousStep && {
      title: context.previousStep.title,
      expectedResult: context.previousStep.expectedResult,
    },
    nextStep: context.nextStep && {
      title: context.nextStep.title,
      instruction: context.nextStep.instruction,
    },
  };
}

/** One image as an inline part (never base64 inside text). */
export const imagePart = (image: VisionImage): Part => ({
  inlineData: {
    mimeType: image.mimeType,
    data: Buffer.from(image.bytes).toString('base64'),
  },
});

/**
 * Context text first, then each reference image labelled right before it, then the image to
 * judge. Images are separate parts (never base64 inside text); the model is told they are data.
 */
export function visionParts(
  contextText: string,
  references: VisionImage[],
  current: VisionImage,
  currentLabel: string,
): Part[] {
  return [
    { text: contextText },
    ...references.flatMap((image, i): Part[] => [
      {
        text: `Reference image ${i + 1} of ${references.length}: what this step looks like when done correctly.`,
      },
      imagePart(image),
    ]),
    { text: currentLabel },
    imagePart(current),
  ];
}
