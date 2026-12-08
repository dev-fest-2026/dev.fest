import { THUMB_W } from './change';
import { goodFeatures, trackLK, type Gray, type Pt } from './flow';
import { describeMotion, estimateCamera, MotionSummary, type CameraModel, type MotionSample } from './motion';
import type { SignalCue } from './signals';

/**
 * EXPERIMENT (docs/visual-perception/EXPERIMENT-MEDIAPIPE.md, step 3): optical flow as a signal source,
 * NEXT_PUBLIC_PERCEPTION_SIGNALS=flow. Small grey frames at about 10 fps, tracked with Lucas–Kanade
 * (flow.ts); the camera's own movement is separated from movement in the scene (motion.ts). The cue
 * says whether something moves, and how far the camera drifted so the heartbeat does not take a moved
 * view for a new state. No model, no download, no network.
 */
export const FLOW_W = 160;
export const FLOW_H = 120;

export interface FlowSettings {
  /** Frames per second tracked (between heartbeat samples too). */
  fps: number;
  /** Share of tracked points moving on their own that counts as movement in the scene… */
  localShare: number;
  /** …when they move at least this far between two frames (px of the 160×120 frame). */
  speed: number;
  /** Camera movement between two frames (px at the centre) that counts as moving. */
  camera: number;
  /** Share of points lost between two frames that counts as movement (fast motion, occlusion). */
  lost: number;
  /** How long nothing must move before the moment counts as settled. */
  stillMs: number;
  /** Detect new points when fewer than this are tracked, and at least every refreshMs. */
  minPoints: number;
  refreshMs: number;
  /** Share of tracks that must agree with the camera model for its drift to be trusted. */
  trustInliers: number;
}

export const DEFAULT_FLOW_SETTINGS: FlowSettings = {
  fps: 10,
  localShare: 0.08,
  speed: 1,
  camera: 1.5,
  lost: 0.4,
  stillMs: 600,
  minPoints: 20,
  refreshMs: 1000,
  trustInliers: 0.6,
};

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && n > 0 ? n : fallback;
};

export function flowSettingsFromEnv(): FlowSettings {
  const d = DEFAULT_FLOW_SETTINGS;
  return {
    ...d,
    fps: num(process.env.NEXT_PUBLIC_FLOW_FPS, d.fps),
    localShare: num(process.env.NEXT_PUBLIC_FLOW_LOCAL_SHARE, d.localShare),
    stillMs: num(process.env.NEXT_PUBLIC_FLOW_STILL_MS, d.stillMs),
  };
}

/** Where the camera model moves the frame centre (px): the drift the heartbeat compensates. */
export function centreShift(model: CameraModel | null, w = FLOW_W, h = FLOW_H): { dx: number; dy: number } {
  if (!model) return { dx: 0, dy: 0 };
  const cx = w / 2;
  const cy = h / 2;
  const cos = model.scale * Math.cos(model.angle);
  const sin = model.scale * Math.sin(model.angle);
  return { dx: cos * cx - sin * cy + model.dx - cx, dy: sin * cx + cos * cy + model.dy - cy };
}

/** Turns a stream of frames into cues; pure, so it is tested with synthetic frames. */
export class FlowTracker {
  private previous: Gray | null = null;
  private points: Pt[] = [];
  private detectedAt = -Infinity;
  private movedAt = -Infinity;
  private shift = { dx: 0, dy: 0 };
  /** The camera moved in a frame without a reliable model since the last cue. */
  private shiftUntrusted = false;
  /** Too few trackable points (blank view): no cue, the pixel rules decide. */
  private blind = true;
  /** Fewer points than minPoints were tracked: pixel motion must also count (withPixels). */
  private weak = true;
  /** Local movement since the last reset, for logs (and a possible later movement summary). */
  readonly summary = new MotionSummary();
  last: MotionSample | null = null;

  constructor(private readonly settings: FlowSettings = DEFAULT_FLOW_SETTINGS) {}

  process(frame: Gray, at: number): void {
    const s = this.settings;
    const prev = this.previous;
    this.previous = frame;
    if (!prev) return this.detect(frame, at);
    if (this.points.length < s.minPoints || at - this.detectedAt >= s.refreshMs) this.detect(prev, at);
    this.blind = this.points.length < 3;
    const tracks = trackLK(prev, frame, this.points);
    // No camera model when most points were lost: that is movement too (see `lost`).
    const model = estimateCamera(tracks);
    const sample = describeMotion(tracks, model, frame.w, frame.h);
    this.last = sample;
    const moved = this.blind ? false : sample.camera >= s.camera || sample.lost >= s.lost || (sample.local >= s.localShare && sample.speed >= s.speed);
    if (moved) this.movedAt = at;
    const shift = centreShift(model, frame.w, frame.h);
    // A move is measured well only with a model most tracks agree on and few tracks lost.
    const reliable = !!model && model.total > 0 && model.inliers / model.total >= s.trustInliers && sample.lost < s.lost;
    if (this.blind || (!reliable && (moved || Math.hypot(shift.dx, shift.dy) > 0.5))) this.shiftUntrusted = true;
    this.shift = { dx: this.shift.dx + shift.dx, dy: this.shift.dy + shift.dy };
    this.summary.add(sample, at);
    this.points = tracks.filter((t) => t.ok).map((t) => t.to);
    this.weak = this.points.length < s.minPoints;
  }

  /** Cue for a heartbeat sample; the camera shift is handed over once, in thumbnail pixels. */
  cue(now: number): SignalCue | undefined {
    if (this.blind) return undefined;
    const k = THUMB_W / FLOW_W;
    const shift = { dx: this.shift.dx * k, dy: this.shift.dy * k };
    const shiftTrusted = !this.shiftUntrusted;
    this.shift = { dx: 0, dy: 0 };
    this.shiftUntrusted = false;
    return { moving: now - this.movedAt < this.settings.stillMs, covering: false, shift, shiftTrusted, withPixels: this.weak };
  }

  private detect(frame: Gray, at: number): void {
    this.points = goodFeatures(frame, { quality: 0.01, minDistance: 6 }); // enough points on plain scenes
    this.detectedAt = at;
  }
}

/** Grey levels of a video (or any image) scaled to w×h; shared with the heartbeat thumbnails. */
export function readGray(source: CanvasImageSource, canvas: HTMLCanvasElement, w: number, h: number): Float32Array {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  return out;
}

/** Runs the tracker on the live video at settings.fps until closed; cue() answers the heartbeat. */
export function startFlowSignals(video: () => HTMLVideoElement | null, settings: FlowSettings) {
  const tracker = new FlowTracker(settings);
  const canvas = document.createElement('canvas');
  let frames = 0;
  let total = 0;
  let max = 0;
  const timer = setInterval(() => {
    const v = video();
    if (!v?.videoWidth) return;
    const t0 = performance.now();
    tracker.process({ data: readGray(v, canvas, FLOW_W, FLOW_H), w: FLOW_W, h: FLOW_H }, Date.now());
    const ms = performance.now() - t0;
    frames++;
    total += ms;
    max = Math.max(max, ms);
  }, 1000 / settings.fps);
  return {
    cue: (now: number) => tracker.cue(now),
    stats: () => ({ frames, meanMs: frames ? total / frames : 0, maxMs: max }),
    close() {
      clearInterval(timer);
      console.info('[flow] stats', { frames, meanMs: frames ? total / frames : 0, maxMs: max });
    },
  };
}
