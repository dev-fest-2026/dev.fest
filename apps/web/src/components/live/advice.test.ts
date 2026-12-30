import { describe, expect, it } from 'vitest';
import { nextAdvice } from './advice';

const mistake = nextAdvice(null, { phase: 'MISTAKE', message: 'Move the washer back.' });

describe('live guidance advice', () => {
  it('treats a blocked camera after a mistake as a visibility warning', () => {
    expect(mistake?.title).toBe('Fix this');
    const blocked = nextAdvice(mistake, { phase: 'UNCERTAIN', message: 'Show the work area.' });
    expect(blocked).toEqual({
      severity: 'warning',
      title: 'Can’t see it clearly',
      text: 'Show the work area.',
    });
    expect(nextAdvice(blocked, { phase: 'UNCERTAIN', message: null })).toBe(blocked);
    expect(nextAdvice(blocked, { phase: 'UNCERTAIN', message: 'Show the work area.' })).toBe(blocked);
    expect(nextAdvice(blocked, { phase: 'READY_TO_VERIFY', message: 'Looks done.' })?.title)
      .toBe('Looks done');
  });

  it('does not infer a correction from a look with no confirmed finding', () => {
    expect(nextAdvice(mistake, { phase: 'IN_PROGRESS', message: null })).toBeNull();
  });

  it('retains a confirmed mistake while the observer suppresses a repeat message', () => {
    expect(nextAdvice(mistake, { phase: 'MISTAKE', message: null })).toBe(mistake);
  });
});