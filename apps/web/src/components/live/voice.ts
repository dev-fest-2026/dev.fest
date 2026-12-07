/**
 * Voice adapter (ARCHITECTURE §7.7): says guidance that is already on screen, so captions are always
 * there. Perception never speaks; it hands text to this adapter, which owns interruption and
 * repetition:
 *
 * - `interrupt` (a correction, a check result) cuts what is being said; `queue` waits, and only the
 *   latest queued line is kept, so speech never lags behind the work;
 * - the same line is not said again within `repeatMs`;
 * - off means silent: nothing is queued for later.
 *
 * Today the port is the browser's speech synthesis. 🚩 Gemini Live (natural voice, questions,
 * Sinhala/Tamil) can replace the port later and receive only these validated lines.
 */
export interface SpeechPort {
  /** Starts saying `text`; calls `done` once when it ends, fails or is cancelled. */
  speak(text: string, done: () => void): void;
  cancel(): void;
}

export type Priority = 'interrupt' | 'queue';

export interface VoiceOptions {
  now: () => number;
  isEnabled: () => boolean;
  onSpeaking: (speaking: boolean) => void;
  repeatMs?: number;
}

export class Voice {
  private speaking: string | null = null;
  private queued: string | null = null;
  private readonly lastSaid = new Map<string, number>();
  private turn = 0;
  private readonly repeatMs: number;

  constructor(
    private readonly port: SpeechPort | null,
    private readonly options: VoiceOptions,
  ) {
    this.repeatMs = options.repeatMs ?? 20_000;
  }

  say(text: string, priority: Priority = 'queue'): void {
    const line = text.trim();
    if (!line || !this.port || !this.options.isEnabled()) return;
    if (line === this.speaking || line === this.queued) return;
    const last = this.lastSaid.get(line);
    if (last !== undefined && this.options.now() - last < this.repeatMs) return;
    if (priority === 'interrupt') {
      this.queued = null;
      if (this.speaking) this.port.cancel();
      this.start(line);
    } else if (this.speaking) {
      this.queued = line;
    } else {
      this.start(line);
    }
  }

  /** Silence now (voice turned off, page left). */
  cancel(): void {
    this.queued = null;
    if (!this.speaking) return;
    this.turn++;
    this.speaking = null;
    this.port?.cancel();
    this.options.onSpeaking(false);
  }

  private start(line: string): void {
    const turn = ++this.turn;
    this.speaking = line;
    this.lastSaid.set(line, this.options.now());
    this.options.onSpeaking(true);
    this.port!.speak(line, () => this.finished(turn));
  }

  private finished(turn: number): void {
    if (turn !== this.turn) return; // an interrupted line ending late
    this.speaking = null;
    const next = this.queued;
    this.queued = null;
    if (next && this.options.isEnabled()) this.start(next);
    else this.options.onSpeaking(false);
  }
}

/** The browser's speech synthesis, or null where there is none. */
export function browserSpeech(): SpeechPort | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const synth = window.speechSynthesis;
  return {
    speak(text, done) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = document.documentElement.lang || 'en';
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearTimeout(guard);
        done();
      };
      // Some browsers drop the end event: never let a lost event keep observation paused.
      const guard = setTimeout(end, 3000 + text.length * 90);
      utterance.onend = end;
      utterance.onerror = end;
      synth.speak(utterance);
    },
    cancel: () => synth.cancel(),
  };
}
