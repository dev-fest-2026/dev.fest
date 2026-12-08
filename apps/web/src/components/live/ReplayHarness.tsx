'use client';
import { useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { ObservationResult } from '@guidelens/shared';
import { measureQuality } from '../camera/quality';
import { FLOW_H, FLOW_W, flowSettingsFromEnv, FlowTracker, readGray } from './flowSignals';
import { loadHandDetector, type HandDetector } from './handLandmarker';
import { Heartbeat, SAMPLE_MS } from './heartbeat';
import { changedShare, THUMB_H, THUMB_W, type Thumb } from './change';
import { sample } from './LiveGuide';
import { parseActions, scoreReplay, type Action, type ReplayLook, type ReplayScore } from './replay';
import { lookSettingsFromEnv } from './schedule';
import { combineCues, handSettingsFromEnv, HandTracker, type SignalSource } from './signals';

/**
 * EXPERIMENT (dev only): replays a local clip through the real Heartbeat with each signal source,
 * Gemini mocked, on a simulated clock (one sample per 400 ms of clip time; flow also tracks the frames
 * in between at its own rate). Clips stay on this machine:
 * pick a file, or put it in public/replay/ (git-ignored) and open /dev/replay?clip=/replay/name.mp4.
 * Mark each action by holding Space while the clip plays (or type "2-3.5, 6-7.2"). Or record a clip
 * here with the camera and hold Space during each action while recording; "Save" downloads the clip and
 * its marks (put them in public/replay/ to replay them later). Nothing is uploaded.
 */
interface Run {
  source: SignalSource;
  score: ReplayScore;
  looks: ReplayLook[];
  skipped: number;
  /** Mean and max time of one heartbeat sample (thumbnail, change detection, hands if on). */
  tickMs: { mean: number; max: number };
  hands?: ReturnType<HandDetector['stats']>;
  /** Flow: frames tracked and time per frame (grey frame + tracking + camera model). */
  flow?: { frames: number; meanMs: number; maxMs: number };
}

/** Lets pending promise callbacks run; a MessageChannel task is not throttled in a hidden tab. */
const flush = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
const seek = (video: HTMLVideoElement, t: number) =>
  new Promise<void>((resolve) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = t;
  });

/** Recorded WebM often reports no duration until it is seeked to the end. */
async function duration(video: HTMLVideoElement): Promise<number> {
  if (video.readyState < 1) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  if (!Number.isFinite(video.duration)) await seek(video, 1e6);
  return video.duration;
}

/** Best shift within ±10 thumbnail px and the share there (diagnostic only). */
function wideAlign(a: Thumb, b: Thumb) {
  let best = { share: 1, dx: 0, dy: 0 };
  for (let dy = -10; dy <= 10; dy++)
    for (let dx = -10; dx <= 10; dx++) {
      const share = changedShare(a, b, THUMB_W, THUMB_H, 0, { dx, dy });
      if (share < best.share) best = { share, dx, dy };
    }
  return best;
}

/** The look's frame as a JPEG data URL, 640 px wide (the live capture size), for the offline A/B. */
function frameJpeg(video: HTMLVideoElement): string {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = Math.round((640 * video.videoHeight) / video.videoWidth);
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

async function replay(
  video: HTMLVideoElement,
  source: SignalSource,
  actions: Action[],
  latencyMs: number,
  detector: HandDetector | null,
  exportFrames = false,
): Promise<Run> {
  const canvas = document.createElement('canvas');
  const hands = new HandTracker(handSettingsFromEnv());
  const flowSettings = flowSettingsFromEnv();
  const flow = source === 'flow' || source === 'combined' ? new FlowTracker(flowSettings) : null;
  const useHands = (source === 'hands' || source === 'combined') && !!detector;
  const handCue = (at: number) => (useHands ? hands.update(detector!.detect(video, at), at) : undefined);
  if (useHands) detector!.resetStats();
  const flowCanvas = document.createElement('canvas');
  const flowCost = { frames: 0, total: 0, max: 0 };
  const looks: ReplayLook[] = [];
  const open: { due: number; answer: () => void }[] = [];
  let now = 0;
  let skipped = 0;
  let lastAnsweredAt = -Infinity;
  const hbRef: { hb?: Heartbeat } = {};
  const hb = new Heartbeat('replay', lookSettingsFromEnv(), {
    now: () => now,
    sample: () => sample(video, canvas),
    capture: async () => {
      const q = measureQuality(video, video.videoWidth, video.videoHeight);
      return q.tooDark ? { skipped: 'dark' } : q.blurry ? { skipped: 'blurry' } : { frame: 'replay' };
    },
    // Mocked Gemini, the same for both sources: reports an action when one ended since its last look.
    observe: (req) =>
      new Promise<ObservationResult>((resolve) => {
        const at = now / 1000;
        const d = hbRef.hb?.diag;
        // Diagnostic: the share at the best shift within ±10 px tells whether alignment alone explains the change.
        const diag = d && { share: d.share, lookShare: d.lookShare, drift: d.drift, wide: wideAlign(d.observed, d.current) };
        const jpeg = exportFrames ? frameJpeg(video) : undefined;
        looks.push({ at, trigger: req.trigger, moving: req.moving, motion: flow?.summary.summary(), diag, jpeg });
        flow?.summary.reset();
        const sawAction = actions.some((a) => a.end > lastAnsweredAt && a.end <= at);
        lastAnsweredAt = at;
        open.push({
          due: now + latencyMs,
          answer: () =>
            resolve({
              stepId: 'replay',
              phase: 'IN_PROGRESS',
              message: null,
              highlights: [],
              mistake: null,
              observedState: 'replay',
              change: sawAction ? 'action' : null,
              memory: { stepId: 'replay', observations: looks.length, lastState: 'replay', lastCriteria: {}, streak: null },
            }),
        });
      }),
    onBusy: () => {},
    onResult: () => {},
    onSkipped: () => skipped++,
    onError: () => {},
    onScene: () => {},
    signals:
      flow && useHands
        ? (at) => combineCues(flow.cue(at), handCue(at))
        : flow
          ? (at) => flow.cue(at)
          : useHands
            ? handCue
            : undefined,
  });
  hbRef.hb = hb;
  const end = await duration(video);
  // Flow tracks every frame at its own rate (rounded up so frames divide SAMPLE_MS); the heartbeat
  // samples every SAMPLE_MS.
  const step = flow ? SAMPLE_MS / Math.ceil((SAMPLE_MS * flowSettings.fps) / 1000) : SAMPLE_MS;

  let total = 0, max = 0, ticks = 0;
  for (let t = 0; t <= end * 1000 + 1e-6; t += step) {
    now = t;
    await seek(video, now / 1000);
    if (flow) {
      const t0 = performance.now();
      flow.process({ data: readGray(video, flowCanvas, FLOW_W, FLOW_H), w: FLOW_W, h: FLOW_H }, now);
      const ms = performance.now() - t0;
      flowCost.frames++;
      flowCost.total += ms;
      flowCost.max = Math.max(flowCost.max, ms);
    }
    if (Math.abs(t / SAMPLE_MS - Math.round(t / SAMPLE_MS)) > 1e-6) continue;
    for (const o of open.filter((x) => x.due <= now)) {
      open.splice(open.indexOf(o), 1);
      o.answer();
    }
    await flush();
    const t0 = performance.now();
    hb.tick();
    const ms = performance.now() - t0;
    total += ms;
    max = Math.max(max, ms);
    ticks++;
    await flush();
  }
  hb.stop();
  return {
    source,
    score: scoreReplay(looks, actions, end),
    looks,
    skipped,
    tickMs: { mean: total / ticks, max },
    hands: useHands ? detector?.stats() : undefined,
    flow: flow ? { frames: flowCost.frames, meanMs: flowCost.total / Math.max(1, flowCost.frames), maxMs: flowCost.max } : undefined,
  };
}

function mediapipeBytes() {
  const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const mine = entries.filter((e) => e.name.includes('/mediapipe/') || e.name.includes('tasks-vision'));
  return {
    files: mine.map((e) => ({ name: e.name.split('/').pop(), transfer: e.transferSize, decoded: e.decodedBodySize })),
    transfer: mine.reduce((s, e) => s + e.transferSize, 0),
    decoded: mine.reduce((s, e) => s + e.decodedBodySize, 0),
  };
}

export function ReplayHarness({ clip, delegate }: { clip: string | null; delegate: 'GPU' | 'CPU' }) {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(clip);
  const [name, setName] = useState(clip ?? '');
  const [marks, setMarks] = useState('');
  const [latency, setLatency] = useState('3000');
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const markStart = useRef<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [clipName, setClipName] = useState('clip1-finger');
  const preview = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recordedAt = useRef(0);
  const [recorded, setRecorded] = useState<Blob | null>(null);
  /** Mark times: seconds since recording started, or the playing clip's time. */
  const markTime = () => (recorder.current ? (performance.now() - recordedAt.current) / 1000 : video.current?.currentTime ?? null);

  // ?clip=/replay/x.mp4, with marks from /replay/x.marks.json if that exists.
  useEffect(() => {
    if (!clip) return;
    fetch(clip.replace(/\.[^.]+$/, '.marks.json'))
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => t && setMarks(t.trim()))
      .catch(() => {});
  }, [clip]);

  // Hold Space while an action happens (clip playing, or while recording).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const at = markTime();
      if (at === null) return;
      e.preventDefault();
      markStart.current = at;
    };
    const up = (e: KeyboardEvent) => {
      const at = markTime();
      if (e.code !== 'Space' || markStart.current === null || at === null) return;
      e.preventDefault();
      const range = `${markStart.current.toFixed(2)}-${at.toFixed(2)}`;
      markStart.current = null;
      setMarks((m) => (m.trim() ? `${m.trim()}, ${range}` : range));
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  async function record() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
      if (preview.current) preview.current.srcObject = stream;
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const clipBlob = new Blob(chunks, { type: 'video/webm' });
        setRecorded(clipBlob);
        setSrc(URL.createObjectURL(clipBlob));
        setName(`${clipName}.webm`);
        recorder.current = null;
        setRecording(false);
      };
      setMarks('');
      setRuns([]);
      // Space must reach the page, not click the focused button or type into a field.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      rec.start();
      recordedAt.current = performance.now();
      recorder.current = rec;
      setRecording(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function save() {
    if (!recorded) return;
    const download = (data: Blob, file: string) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data);
      a.download = file;
      a.click();
      URL.revokeObjectURL(a.href);
    };
    download(recorded, `${clipName}.webm`);
    download(new Blob([JSON.stringify(parseActions(marks))], { type: 'application/json' }), `${clipName}.marks.json`);
  }

  async function run() {
    const v = video.current;
    if (!v) return;
    setError(null);
    try {
      const actions = parseActions(marks);
      v.pause();
      // `?modes=pixel,flow` runs a subset (hands are skipped when no hand mode is asked for).
      const asked = new URLSearchParams(window.location.search).get('modes')?.split(',');
      const want = (m: SignalSource) => !asked || asked.includes(m);
      // `?export=1`: keep each look's frame, and save flow's looks for the offline Gemini A/B.
      const exportAb = new URLSearchParams(window.location.search).get('export') === '1';
      const results: Run[] = [];
      for (const m of ['pixel', 'flow'] as const)
        if (want(m)) {
          setBusy(m);
          results.push(await replay(v, m, actions, Number(latency), null, exportAb));
        }
      if (want('hands') || want('combined')) {
        setBusy('loading hand model');
        const detector = await loadHandDetector(delegate);
        for (const m of ['hands', 'combined'] as const)
          if (want(m)) {
            setBusy(m);
            results.push(await replay(v, m, actions, Number(latency), detector));
          }
        detector.close();
      }
      setRuns(results);
      const report = { clip: name, duration: v.duration, actions, latencyMs: Number(latency), download: mediapipeBytes(), runs: results };
      (window as unknown as { __replay: unknown }).__replay = report;
      const flowRun = results.find((r) => r.source === 'flow');
      if (exportAb && flowRun) {
        const res = await fetch('/dev/replay/save', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: name.replace(/\.\w+$/, ''), duration: v.duration, actions, looks: flowRun.looks }),
        });
        console.info('[replay] export', await res.text());
      }
      for (const r of results) for (const l of r.looks) delete l.jpeg; // keep the report small
      console.info('[replay]', JSON.stringify(report));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Stack spacing={2} sx={{ p: 2, maxWidth: 900 }}>
      <Typography variant="h5">Replay: pixel vs flow vs hands vs combined (experiment, Gemini mocked)</Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <TextField size="small" label="Clip name" value={clipName} onChange={(e) => setClipName(e.target.value)} disabled={recording} />
        <Button variant="contained" color={recording ? 'error' : 'primary'} onClick={() => (recording ? recorder.current?.stop() : void record())}>
          {recording ? 'Stop recording' : 'Record with camera'}
        </Button>
        <Button variant="outlined" disabled={recording || !recorded} onClick={save}>
          Save clip + marks
        </Button>
      </Stack>
      <video ref={preview} autoPlay muted playsInline style={{ display: recording ? 'block' : 'none', width: '100%', maxWidth: 640 }} />
      {recording && (
        <Alert severity="info">
          Recording: hold Space during each action, release when it ends. Marked so far: {marks.trim() ? marks.split(',').length : 0}
        </Alert>
      )}
      <Button component="label" variant="outlined" sx={{ alignSelf: 'start' }}>
        Choose clip (stays on this computer)
        <input
          hidden
          type="file"
          accept="video/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setSrc(URL.createObjectURL(f));
            setName(f.name);
            setMarks(localStorage.getItem(`replay-marks:${f.name}`) ?? '');
          }}
        />
      </Button>
      {src && <video ref={video} src={src} controls muted playsInline style={{ width: '100%', maxWidth: 640 }} />}
      <TextField
        label="Actions (s): hold Space while the clip plays, or type 2-3.5, 6-7.2"
        value={marks}
        onChange={(e) => setMarks(e.target.value)}
        onBlur={() => name && localStorage.setItem(`replay-marks:${name}`, marks)}
        multiline
      />
      <TextField label="Mocked answer time (ms)" value={latency} onChange={(e) => setLatency(e.target.value)} sx={{ width: 220 }} />
      <Button variant="contained" disabled={!src || !!busy} onClick={() => void run()} sx={{ alignSelf: 'start' }}>
        {busy ? `Running: ${busy}…` : 'Run all four'}
      </Button>
      {error && <Alert severity="error">{error}</Alert>}
      {runs.length > 0 && (
        <pre style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>
          {runs
            .map((r) => `${r.source}: ${JSON.stringify(r.score)}\n  skipped ${r.skipped}, tick ${r.tickMs.mean.toFixed(1)}/${r.tickMs.max.toFixed(1)} ms${r.hands ? `, hands ${JSON.stringify(r.hands)}` : ''}${r.flow ? `, flow ${JSON.stringify(r.flow)}` : ''}\n  looks ${r.looks.map((l) => `${l.at.toFixed(1)}${l.trigger[0]}`).join(' ')}`)
            .join('\n')}
        </pre>
      )}
    </Stack>
  );
}
