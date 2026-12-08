import { HandTracker, type Hands, type HandSettings, type SignalCue } from './signals';

/**
 * EXPERIMENT: MediaPipe Hand Landmarker (VIDEO mode), loaded only when NEXT_PUBLIC_PERCEPTION_SIGNALS
 * is `hands`. The wasm and model are served from public/mediapipe (`pnpm mediapipe:assets`), never a
 * CDN. Returns only landmark positions; signals.ts turns them into general hand cues.
 */
export const MEDIAPIPE_BASE = '/mediapipe';

export interface HandDetector {
  /** Landmarks of the hands in this video frame; `at` must grow (ms). */
  detect: (video: HTMLVideoElement, at: number) => Hands;
  /** Init time, first (warm-up) frame, then count/mean/max of the frames after it (ms). */
  stats: () => { initMs: number; firstMs: number; frames: number; meanMs: number; maxMs: number; delegate: 'GPU' | 'CPU' };
  /** Restart the frame count/mean/max (the warm-up frame stays recorded). */
  resetStats: () => void;
  close: () => void;
}

export async function loadHandDetector(prefer: 'GPU' | 'CPU' = 'GPU'): Promise<HandDetector> {
  const started = performance.now();
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(`${MEDIAPIPE_BASE}/wasm`);
  const create = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${MEDIAPIPE_BASE}/hand_landmarker.task`, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  let delegate = prefer;
  const landmarker = await create(prefer).catch(() => {
    delegate = 'CPU'; // no WebGL2
    return create('CPU');
  });
  const initMs = performance.now() - started;
  let warm = false, frames = 0, total = 0, max = 0, first = 0, last = -1;
  return {
    detect(video, at) {
      const ts = Math.max(Math.round(at), last + 1); // MediaPipe wants strictly increasing timestamps
      last = ts;
      const t0 = performance.now();
      const result = landmarker.detectForVideo(video, ts);
      const ms = performance.now() - t0;
      if (!warm) {
        warm = true;
        first = ms;
      } else {
        frames++;
        total += ms;
        max = Math.max(max, ms);
      }
      return result.landmarks.map((hand) => hand.map(({ x, y }) => ({ x, y })));
    },
    stats: () => ({ initMs, firstMs: first, frames, meanMs: frames ? total / frames : 0, maxMs: max, delegate }),
    resetStats: () => {
      frames = 0;
      total = 0;
      max = 0;
    },
    close: () => landmarker.close(),
  };
}

/**
 * Hand cues for the heartbeat: starts loading the detector and answers `undefined` (pixel rules)
 * until it is ready, when no video frame is there, or if loading failed.
 */
export function startHandSignals(video: () => HTMLVideoElement | null, settings: HandSettings) {
  const tracker = new HandTracker(settings);
  let detector: HandDetector | null = null;
  let closed = false;
  loadHandDetector().then(
    (d) => {
      if (closed) return d.close();
      detector = d;
      console.info('[hands] ready', d.stats());
    },
    (error: unknown) => console.warn('[hands] not available, pixel rules only:', error),
  );
  return {
    cue(now: number): SignalCue | undefined {
      const v = video();
      if (!detector || !v?.videoWidth) return undefined;
      return tracker.update(detector.detect(v, now), now);
    },
    close() {
      closed = true;
      if (detector) console.info('[hands] stats', detector.stats());
      detector?.close();
      detector = null;
    },
  };
}
