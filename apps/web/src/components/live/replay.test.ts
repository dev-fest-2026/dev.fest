import { describe, expect, it } from 'vitest';
import { parseActions, scoreReplay, type ReplayLook } from './replay';

const look = (at: number, trigger = 'CHANGE'): ReplayLook => ({ at, trigger, moving: false });

describe('replay scoring (experiment)', () => {
  const actions = [
    { start: 2, end: 4 },
    { start: 10, end: 12 },
  ];

  it('counts the first look after each action as useful, the rest as wasted', () => {
    const s = scoreReplay([look(3), look(5.5), look(7), look(13)], actions, 20);
    expect(s).toMatchObject({ looks: 4, actions: 2, useful: 2, wasted: 2, midAction: 1, covered: 1 });
    expect(s.meanDelay).toBeCloseTo(1.25); // 1.5 s and 1.0 s
    expect(s.medianDelay).toBeCloseTo(1.25);
  });

  it('an action with no look before the next one starts is not covered', () => {
    const s = scoreReplay([look(11)], actions, 20);
    expect(s).toMatchObject({ useful: 0, covered: 0, midAction: 1, meanDelay: null });
  });

  it('reads marks as JSON or ranges', () => {
    expect(parseActions('2-4, 10-12')).toEqual(actions);
    expect(parseActions(JSON.stringify(actions))).toEqual(actions);
    expect(parseActions('')).toEqual([]);
    expect(() => parseActions('4-2')).toThrow();
  });
});
