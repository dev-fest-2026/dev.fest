import { describe, expect, it, vi } from 'vitest';
import { Voice, type SpeechPort } from './voice';

function setup(enabled = true) {
  const said: string[] = [];
  const ends: (() => void)[] = [];
  const port: SpeechPort = {
    speak: (text, done) => {
      said.push(text);
      ends.push(done);
    },
    cancel: vi.fn(),
  };
  let now = 0;
  const onSpeaking = vi.fn();
  const state = { enabled };
  const voice = new Voice(port, { now: () => now, isEnabled: () => state.enabled, onSpeaking, repeatMs: 20_000 });
  return { voice, port, said, ends, onSpeaking, state, advance: (ms: number) => (now += ms) };
}

describe('voice adapter', () => {
  it('queues behind the current line and keeps only the latest queued line', () => {
    const t = setup();
    t.voice.say('Step 1 of 5: raise thumb.');
    t.voice.say('Looks done.');
    t.voice.say('Step 2 of 5: raise index.');
    expect(t.said).toEqual(['Step 1 of 5: raise thumb.']);
    t.ends[0]!();
    expect(t.said).toEqual(['Step 1 of 5: raise thumb.', 'Step 2 of 5: raise index.']);
    t.ends[1]!();
    expect(t.onSpeaking).toHaveBeenLastCalledWith(false);
  });

  it('a correction interrupts, and the cut line ending late changes nothing', () => {
    const t = setup();
    t.voice.say('Step 2 of 5: raise index.');
    t.voice.say('Queued line.');
    t.voice.say('Lower the middle finger.', 'interrupt');
    expect(t.port.cancel).toHaveBeenCalled();
    expect(t.said.at(-1)).toBe('Lower the middle finger.');
    t.ends[0]!(); // the cancelled line reports its end
    expect(t.onSpeaking).not.toHaveBeenLastCalledWith(false);
    t.ends[1]!();
    expect(t.said).toHaveLength(2); // the queued line was dropped by the correction
    expect(t.onSpeaking).toHaveBeenLastCalledWith(false);
  });

  it('does not repeat the same correction within the window (H6)', () => {
    const t = setup();
    t.voice.say('Lower the middle finger.', 'interrupt');
    t.ends[0]!();
    t.advance(5_000);
    t.voice.say('Lower the middle finger.', 'interrupt');
    expect(t.said).toHaveLength(1);
    t.advance(20_000);
    t.voice.say('Lower the middle finger.', 'interrupt');
    expect(t.said).toHaveLength(2);
  });

  it('says nothing when off, and turning off silences the current line', () => {
    const t = setup(false);
    t.voice.say('Step 1 of 5.');
    expect(t.said).toHaveLength(0);
    t.state.enabled = true;
    t.voice.say('Step 1 of 5.');
    t.voice.say('Next.');
    t.state.enabled = false;
    t.voice.cancel();
    expect(t.onSpeaking).toHaveBeenLastCalledWith(false);
    t.ends[0]!();
    expect(t.said).toHaveLength(1);
  });
});
