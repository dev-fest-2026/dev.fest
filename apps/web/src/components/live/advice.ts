import type { ObservationResult } from '@guidelens/shared';

export type Advice = { severity: 'info' | 'warning' | 'error' | 'success'; title: string; text: string };

/** Map the current observation to advice for both the screen and speech. */
export function nextAdvice(
  before: Advice | null,
  result: Pick<ObservationResult, 'phase' | 'message'>,
): Advice | null {
  if (result.phase === 'MISTAKE')
    return result.message
      ? { severity: 'error', title: 'Fix this', text: result.message }
      : before?.severity === 'error' ? before : null;
  if (result.phase === 'UNCERTAIN') {
    if (before?.severity === 'warning' && before.text === result.message) return before;
    return result.message
      ? { severity: 'warning', title: 'Can’t see it clearly', text: result.message }
      : before?.severity === 'warning' ? before : null;
  }
  // A look can stop reporting a mistake without seeing the correction.
  if (result.phase === 'READY_TO_VERIFY')
    return { severity: 'success', title: 'Looks done', text: 'Hold still and tap “Check my step”.' };
  return null;
}
