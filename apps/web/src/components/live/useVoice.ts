'use client';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { browserSpeech, Voice } from './voice';

/** Voice on/off is remembered on this device; on by default. */
const KEY = 'guidelens.voice';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const readEnabled = () => localStorage.getItem(KEY) !== 'off';

export interface VoiceControl {
  voice: Voice;
  enabled: boolean;
  setEnabled: (on: boolean) => void;
  /** A line is being said: the heartbeat does not look meanwhile (guide H6). */
  speaking: boolean;
  available: boolean;
}

export function useVoice(): VoiceControl {
  const enabled = useSyncExternalStore(subscribe, readEnabled, () => true);
  const available = useSyncExternalStore(subscribe, () => 'speechSynthesis' in window, () => false);
  const [speaking, setSpeaking] = useState(false);
  const [voice] = useState(
    () => new Voice(browserSpeech(), { now: Date.now, isEnabled: readEnabled, onSpeaking: setSpeaking }),
  );
  const setEnabled = useCallback(
    (on: boolean) => {
      localStorage.setItem(KEY, on ? 'on' : 'off');
      if (!on) voice.cancel();
      listeners.forEach((l) => l());
    },
    [voice],
  );
  return { voice, enabled, setEnabled, speaking, available };
}
