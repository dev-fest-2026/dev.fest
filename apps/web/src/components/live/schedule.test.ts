import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK_SETTINGS, nextLook, periodicWait, type LookSettings, type LookState } from './schedule';

const S: LookSettings = DEFAULT_LOOK_SETTINGS;
const T = 1_000_000;
/** Quiet scene, last look 10 s ago, still for 10 s. */
const state = (over: Partial<LookState> = {}): LookState => ({
  now: T,
  lastLookAt: T - 10_000,
  lastMotionAt: T - 10_000,
  changedShare: 0,
  mistakePending: false,
  repeats: 0,
  phase: 'IN_PROGRESS',
  ...over,
});
const trigger = (over: Partial<LookState>, settings = S) => {
  const d = nextLook(state(over), settings);
  return d.look ? `${d.trigger}${d.moving ? ' moving' : ''}` : 'wait';
};

describe('nextLook (when the heartbeat asks Gemini)', () => {
  it('looks when the picture really changed and settled', () => {
    expect(trigger({ changedShare: 0.02 })).toBe('CHANGE');
    expect(trigger({ changedShare: 0.001 })).toBe('wait'); // drift-level difference
  });

  it('all four triggers share the minimum gap', () => {
    const soon = { lastLookAt: T - 4_000 };
    expect(trigger({ ...soon, changedShare: 0.5 })).toBe('wait'); // CHANGE
    expect(trigger({ ...soon, mistakePending: true })).toBe('wait'); // CONFIRM
    expect(trigger(soon, { ...S, periodicMs: 1_000 })).toBe('wait'); // PERIODIC
    expect(trigger({ ...soon, lastMotionAt: T - 100 }, { ...S, movingMs: 1_000 })).toBe('wait'); // MOVING
  });

  it('confirms a mistake seen once with another look, without needing a change', () => {
    expect(trigger({ mistakePending: true })).toBe('CONFIRM');
  });

  it('confirming a mistake seen while moving waits only the minimum gap, not the moving pace', () => {
    const moving = { lastMotionAt: T - 100, mistakePending: true };
    expect(trigger({ ...moving, lastLookAt: T - 5_000 })).toBe('CONFIRM moving');
    expect(trigger({ ...moving, mistakePending: false, lastLookAt: T - 5_000 })).toBe('wait'); // moving pace is 15 s
  });

  it('looks periodically when nothing changed, backing off while answers repeat', () => {
    expect(trigger({ lastLookAt: T - 19_000 })).toBe('wait');
    expect(trigger({ lastLookAt: T - 20_000 })).toBe('PERIODIC');
    expect(trigger({ lastLookAt: T - 30_000, repeats: 1 })).toBe('wait'); // waits 40 s now
    expect(trigger({ lastLookAt: T - 40_000, repeats: 1 })).toBe('PERIODIC');
    expect(periodicWait(S, 0)).toBe(20_000);
    expect(periodicWait(S, 2)).toBe(80_000);
    expect(periodicWait(S, 9)).toBe(120_000); // capped
  });

  it('the back-off cap is configurable and never below the first interval', () => {
    expect(periodicWait({ ...S, maxPeriodicMs: 60_000 }, 5)).toBe(60_000);
    expect(periodicWait({ ...S, maxPeriodicMs: 600_000 }, 5)).toBe(600_000);
    expect(periodicWait({ ...S, maxPeriodicMs: 5_000 }, 3)).toBe(20_000); // a cap below periodicMs is raised to it
  });

  it('a subtle or gradual change is never ignored for longer than the cap', () => {
    expect(trigger({ lastLookAt: T - 120_000, repeats: 50, changedShare: 0.002 })).toBe('PERIODIC');
  });

  it('"looks done" waits for the person to check, unless something changes', () => {
    expect(trigger({ phase: 'READY_TO_VERIFY', lastLookAt: T - 300_000 })).toBe('wait');
    expect(trigger({ phase: 'READY_TO_VERIFY', changedShare: 0.02 })).toBe('CHANGE');
  });

  it('continuous movement is looked at slowly, never ignored indefinitely', () => {
    const moving = { lastMotionAt: T - 200, changedShare: 0.3 };
    expect(trigger({ ...moving, lastLookAt: T - 10_000 })).toBe('wait');
    expect(trigger({ ...moving, lastLookAt: T - 15_000 })).toBe('MOVING moving');
  });

  it('an action that just ended is looked at after the short priority gap, if the picture changed and settled', () => {
    const ended = { actionEnded: true, changedShare: 0.02, lastLookAt: T - 2_500 };
    expect(trigger(ended)).toBe('CHANGE');
    expect(trigger({ ...ended, lastLookAt: T - 1_500 })).toBe('wait'); // inside the priority gap
    expect(trigger({ ...ended, changedShare: 0.001 })).toBe('wait'); // nothing new to see
    expect(trigger({ ...ended, lastMotionAt: T - 300 })).toBe('wait'); // not settled yet
    expect(trigger({ ...ended, actionEnded: false })).toBe('wait'); // no action: the normal gap
  });

  it('settings switch periodic and moving looks off', () => {
    const off = { ...S, periodicMs: 0, movingMs: 0 };
    expect(trigger({ lastLookAt: T - 600_000 }, off)).toBe('wait');
    expect(trigger({ lastMotionAt: T - 200, lastLookAt: T - 600_000 }, off)).toBe('wait');
    expect(trigger({ changedShare: 0.02 }, off)).toBe('CHANGE');
  });
});

describe('nextLook: timely guidance', () => {
  const soon = { lastLookAt: T - S.priorityGapMs };
  it('a step start or an unconfirmed guide looks after the short gap, only while still', () => {
    expect(trigger({ ...soon, stepStart: true })).toBe('START');
    expect(trigger({ ...soon, guidePending: true })).toBe('CONFIRM');
    expect(trigger({ lastLookAt: T - S.priorityGapMs + 100, stepStart: true })).toBe('wait');
    expect(trigger({ ...soon, stepStart: true, lastMotionAt: T })).toBe('wait'); // moving: the action is still going
  });
});
