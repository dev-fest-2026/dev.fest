'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import CenterFocusStrong from '@mui/icons-material/CenterFocusStrong';
import TaskAlt from '@mui/icons-material/TaskAlt';
import VolumeOff from '@mui/icons-material/VolumeOff';
import VolumeUp from '@mui/icons-material/VolumeUp';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { OBSERVE_FRAME_MAX_BYTES, type ObservationPhase, type ObservationResult, type TaskStep } from '@guidelens/shared';
import { attemptKeys, useAiUsage, useObserveStep } from '@/lib/attempts';
import { measureQuality } from '../camera/quality';
import { CAMERA_PROBLEMS, useCamera } from '../camera/useCamera';
import { nextAdvice, type Advice } from './advice';
import { THUMB_H, THUMB_W, type Thumb } from './change';
import { Heartbeat, type PauseReason } from './heartbeat';
import { GuidanceLayer } from './guidance/GuidanceLayer';
import { agrees, guidanceScene, guideShown, MISTAKE_ANCHOR, objectAnchors, parentFor, placeScene, TARGET_ANCHOR } from './guidance/rules';
import type { GridBox } from './guidance/scene';
import { useAnchors } from './guidance/useAnchors';
import { lookSettingsFor } from './observer';
import { lookSettingsFromEnv } from './schedule';
import { useObserver } from './useObserver';
import type { VoiceControl } from './useVoice';

/**
 * Live guidance for the current step. The heartbeat (heartbeat.ts, schedule.ts) decides when to
 * look; the voice (voice.ts) says what is already on screen; boxes are drawn only while the picture
 * still matches the analysed frame (guidance/). Directional guidance comes from the approved
 * workflow text; no model call is made to repeat it. Observation is advisory: only "Check my step"
 * approves.
 */
const SETTINGS = lookSettingsFromEnv();
const DETAILED_OBSERVATIONS = process.env.NEXT_PUBLIC_OBSERVE_DETAIL === '1';

function sample(video: HTMLVideoElement, canvas: HTMLCanvasElement): Thumb {
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, THUMB_W, THUMB_H);
  const { data } = ctx.getImageData(0, 0, THUMB_W, THUMB_H);
  const out = new Float32Array(THUMB_W * THUMB_H);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  return out;
}

function jpeg(video: HTMLVideoElement, maxWidth: number, quality: number, byteLimit?: number): Promise<Blob | null> {
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((blob) => {
    if (!byteLimit || (blob && blob.size <= byteLimit)) {
      resolve(blob);
      return;
    }
    // Keep the same captured pixels and timestamp when the detail JPEG is too large.
    const fallback = document.createElement('canvas');
    const fallbackScale = Math.min(1, 640 / canvas.width);
    fallback.width = Math.round(canvas.width * fallbackScale);
    fallback.height = Math.round(canvas.height * fallbackScale);
    fallback.getContext('2d')!.drawImage(canvas, 0, 0, fallback.width, fallback.height);
    fallback.toBlob((smaller) => resolve(smaller && smaller.size <= byteLimit ? smaller : null), 'image/jpeg', quality);
  }, 'image/jpeg', quality));
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const PHASE: Record<ObservationPhase, { label: string; color: 'default' | 'info' | 'warning' | 'success' | 'error' }> = {
  NOT_STARTED: { label: 'Not started', color: 'default' },
  IN_PROGRESS: { label: 'In progress', color: 'info' },
  MISTAKE: { label: 'Mistake', color: 'error' },
  UNCERTAIN: { label: 'Can’t see clearly', color: 'warning' },
  READY_TO_VERIFY: { label: 'Looks done', color: 'success' },
};

type TaggedAdvice = Advice & { stepId: string };

/** What the voice says for advice already on screen: corrections as they are, the rest with their title. */
const spoken = (a: Advice) => (a.severity === 'error' || a.severity === 'warning' ? a.text : `${a.title}. ${a.text}`);

export interface LiveGuideProps {
  attemptId: string;
  step: TaskStep;
  stepNumber: number;
  total: number;
  /** How to get into the start position (the task description), shown before the first approval. */
  setup: string | null;
  showSetup: boolean;
  checking: boolean;
  /** Uploads the photo as the step's proof and asks for formal verification. */
  onCheck: (photo: File, confirmedManualChecks: string[]) => Promise<void>;
  voice: VoiceControl;
}

export function LiveGuide({ attemptId, step, stepNumber, total, setup, showSetup, checking, onCheck, voice }: LiveGuideProps) {
  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(true);
  // Tagged with their step, so a new step simply shows nothing until it is observed.
  const [lastObservation, setObservation] = useState<ObservationResult | null>(null);
  const [lastAdvice, setAdvice] = useState<TaggedAdvice | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [budgetOut, setBudgetOut] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  /** The live picture still matches the frame the last answer is about: only then are boxes drawn. */
  const [sceneMatches, setSceneMatches] = useState(false);
  const [ticked, setTicked] = useState<{ stepId: string; ids: string[] }>({ stepId: step.id, ids: [] });
  const observation = lastObservation?.stepId === step.id ? lastObservation : null;
  const advice = lastAdvice?.stepId === step.id ? lastAdvice : null;
  const confirmed = ticked.stepId === step.id ? ticked.ids : [];
  const { videoRef, ...camera } = useCamera(open);
  const observe = useObserveStep(attemptId).mutateAsync;
  const usage = useAiUsage();
  const qc = useQueryClient();
  const { voice: speech, speaking } = voice;

  // EXPERIMENT: who answers the heartbeat's looks (heartbeat / live / shadow, see observer.ts).
  const observer = useObserver(attemptId, open && camera.ready, observe);
  const observeFn = observer.observe;
  const stream = observer.stream;
  const settings = lookSettingsFor(SETTINGS, observer.settings);

  const heartbeat = useRef<Heartbeat | null>(null);
  const stepId = useRef(step.id);
  const adviceSaid = useRef<TaggedAdvice | null>(null);
  /** performance.now() when the frame being analysed was captured, and of the last answer's frame (anchors.ts). */
  const captureAt = useRef(0);
  const observedAt = useRef(0);
  const tracker = useAnchors(videoRef, open ? camera.stream : null);
  const [anchored, setAnchored] = useState<{ result: ObservationResult; labels: Set<string>; confirmed: boolean; capturedAt: number } | null>(null);
  /** The last answer and whether its guide agreed with the one before (two looks on the same part). */
  const guideHistory = useRef<{ result: ObservationResult; confirmed: boolean; capturedAt: number } | null>(null);
  // Each answer re-places the anchors on the parts it boxed, in the frame it analysed; a box with
  // nothing to follow stays untracked (shown only while the picture is unchanged).
  useEffect(() => {
    if (!observation) return;
    const capturedAt = observedAt.current;
    let confirmed = guideHistory.current?.result === observation && guideHistory.current.confirmed;
    if (guideHistory.current?.result !== observation) {
      const prior = guideHistory.current;
      const isMistake = observation.phase === 'MISTAKE';
      const before = prior?.result.stepId === observation.stepId &&
        (prior.result.phase === 'MISTAKE') === isMistake && tracker?.isAfterOverlap(prior.capturedAt) !== false
        ? (isMistake ? prior.result.mistake?.where : prior.result.guide) : null;
      confirmed = agrees(before, isMistake ? observation.mistake?.where : observation.guide);
      guideHistory.current = { result: observation, confirmed, capturedAt };
    }
    const labels = new Set<string>();
    if (tracker) {
      tracker.clear();
      const highlights = objectAnchors(observation.highlights);
      tracker.seedAll(highlights.map(({ id, box2d }) => ({ id, box: box2d })), capturedAt);
      for (const { id } of highlights) if (tracker.get(id)) labels.add(id);
      // A part follows the object it sits in (a finger with the hand): small plain parts give the
      // tracker too little to hold on to themselves (§20).
      const objects = highlights.filter(({ id }) => labels.has(id)).map(({ id, box2d }) => ({ label: id, box2d }));
      const seedPart = (id: string, box: GridBox) => {
        const parent = parentFor(box, objects);
        return parent ? tracker.seedWithin(id, parent, box, capturedAt) : tracker.seed(id, box, capturedAt, true);
      };
      if (observation.guide && seedPart(TARGET_ANCHOR, observation.guide.box2d)) labels.add(TARGET_ANCHOR);
      const wrong = observation.mistake?.where;
      if (wrong && seedPart(MISTAKE_ANCHOR, wrong.box2d)) labels.add(MISTAKE_ANCHOR);
      if (observation.phase === 'MISTAKE' && confirmed) {
        tracker.confirmClearView(MISTAKE_ANCHOR, capturedAt, performance.now());
      } else if ((observation.phase === 'IN_PROGRESS' || observation.phase === 'NOT_STARTED') &&
        guideShown(observation.guide, confirmed, labels.has(TARGET_ANCHOR))) {
        tracker.confirmClearView(TARGET_ANCHOR, capturedAt, performance.now());
      }
    }
    setAnchored({ result: observation, labels, confirmed, capturedAt });
  }, [tracker, observation]);

  // The heartbeat runs while the camera is open; it is stopped (late answers dropped) when it closes.
  useEffect(() => {
    if (!open || !camera.ready || !observeFn) return;
    const canvas = document.createElement('canvas');
    const hb = new Heartbeat(stepId.current, settings, {
      now: Date.now,
      sample: () => {
        const video = videoRef.current;
        return video?.videoWidth ? sample(video, canvas) : null;
      },
      capture: async () => {
        const video = videoRef.current;
        if (!video?.videoWidth) return { skipped: 'dark' };
        // No call for a frame the model could not judge anyway.
        const quality = measureQuality(video, video.videoWidth, video.videoHeight);
        if (quality.tooDark) return { skipped: 'dark' };
        if (quality.blurry) return { skipped: 'blurry' };
        captureAt.current = performance.now();
        const detail = DETAILED_OBSERVATIONS && observer.settings.mode === 'heartbeat';
        // Leave room for the base64 padding enforced by the API schema.
        const blob = detail ? await jpeg(video, 1280, 0.75, OBSERVE_FRAME_MAX_BYTES - 2) : await jpeg(video, 640, 0.75);
        return blob ? { frame: await base64(blob) } : { skipped: 'blurry' };
      },
      // Evidence of the action between looks: smaller, and no quality gate (a blurred hand still shows motion).
      keyframe: async () => {
        const video = videoRef.current;
        if (!video?.videoWidth) return null;
        const blob = await jpeg(video, 480, 0.7);
        return blob ? base64(blob) : null;
      },
      observe: observeFn,
      onBusy: setLooking,
      onScene: setSceneMatches,
      onSkipped: (reason, moving) => {
        // While moving, the next sharp sample is taken instead, so no hint is needed.
        if (reason === 'dark') setHint('Too dark: add light.');
        else if (!moving) setHint('Blurry: hold still for a moment.');
      },
      onResult: (result) => {
        setHint(null);
        setSceneMatches(false); // the next sample says whether the picture still matches
        observedAt.current = captureAt.current;
        setObservation(result);
        const before = adviceSaid.current?.stepId === result.stepId ? adviceSaid.current : null;
        const next = nextAdvice(before, result);
        const tagged = next && (next === before ? before : { ...next, stepId: result.stepId });
        adviceSaid.current = tagged;
        setAdvice(tagged);
        // A step's first advice waits for the step's instruction instead of cutting it off.
        if (next && tagged !== before) speech.say(spoken(next), next.severity === 'success' || !before ? 'queue' : 'interrupt');
      },
      onError: (kind, message) => {
        if (kind === 'budget') {
          setBudgetOut(message);
          setAuto(false);
        } else if (kind === 'conflict') {
          void qc.invalidateQueries({ queryKey: attemptKeys.all }); // the attempt moved on: reload it
        } else if (kind === 'auth') {
          setHint('You were signed out. Sign in again to keep watching.');
        } else {
          setHint(`${message} Trying again shortly.`);
        }
      },
    });
    const onVisibility = () => (document.hidden ? hb.pause('hidden') : hb.resume('hidden'));
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    hb.start();
    heartbeat.current = hb;
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      hb.stop();
      heartbeat.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settings are fixed per page load
  }, [open, camera.ready, observeFn, qc, speech, videoRef]);

  // EXPERIMENT: optional extra frames into the Live session between looks (NEXT_PUBLIC_LIVE_STREAM_MS).
  useEffect(() => {
    const ms = observer.settings.streamMs;
    if (!open || !camera.ready || observer.settings.mode === 'heartbeat' || ms <= 0 || checking) return;
    const timer = setInterval(async () => {
      const video = videoRef.current;
      if (!video?.videoWidth || document.hidden) return;
      const blob = await jpeg(video, 640, 0.7);
      if (blob) stream(await base64(blob));
    }, ms);
    return () => clearInterval(timer);
  }, [open, camera.ready, checking, observer.settings, stream, videoRef]);

  // Pause reasons follow the page: a check, watching off, a line being said (guide H6).
  useEffect(() => {
    const hb = heartbeat.current;
    if (!hb) return;
    const set = (reason: PauseReason, on: boolean) => (on ? hb.pause(reason) : hb.resume(reason));
    set('check', checking);
    set('off', !auto);
    set('speech', speaking);
  }, [checking, auto, speaking, open, camera.ready, observeFn]);

  // A new step: clean memory, late answers for the old step dropped.
  useEffect(() => {
    stepId.current = step.id;
    heartbeat.current?.setStep(step.id);
  }, [step.id]);

  // Directional guidance, said once the camera is on (the tap also lets the browser speak).
  useEffect(() => {
    if (!open || !camera.ready) return;
    const start = showSetup && setup ? `Start position: ${setup} ` : '';
    speech.say(`${start}Step ${stepNumber} of ${total}: ${step.title}. ${step.instruction}`);
  }, [open, camera.ready, showSetup, setup, stepNumber, total, step.title, step.instruction, speech]);

  async function check() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const blob = await jpeg(video, 1280, 0.9);
    if (!blob) return;
    await onCheck(new File([blob], `step-${stepNumber}-${Date.now()}.jpg`, { type: 'image/jpeg' }), confirmed);
  }

  const track = camera.stream?.getVideoTracks()[0];
  const mirrored = track?.getSettings().facingMode !== 'environment';
  const placed = anchored?.result === observation ? anchored : null;
  const scene = useMemo(() => {
    if (!observation || checking) return [];
    // A tracked graphic follows its part; an untracked one is shown only while the picture still matches the analysed frame.
    const tracked = (a: string) => placed?.labels.has(a) ?? false;
    const showGuide = guideShown(observation.guide, placed?.confirmed ?? false, tracked(TARGET_ANCHOR));
    return placeScene(guidanceScene(observation, showGuide), tracked, sceneMatches);
  }, [observation, checking, sceneMatches, placed]);
  const manual = step.manualChecks.map((text, i) => ({ id: `m${i + 1}`, text }));
  const used = usage.data;

  return (
    <Paper variant="outlined" component="section" aria-labelledby="live-title" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Typography id="live-title" variant="h6" component="h2">
            Live guidance
          </Typography>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
            {voice.available && (
              <FormControlLabel
                control={<Switch size="small" checked={voice.enabled} onChange={(e) => voice.setEnabled(e.target.checked)} />}
                label={
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
                    {voice.enabled ? <VolumeUp fontSize="small" /> : <VolumeOff fontSize="small" />}
                    Voice
                  </Stack>
                }
              />
            )}
            {observer.settings.mode !== 'heartbeat' && (
              <Chip
                size="small"
                variant="outlined"
                color={observer.stats?.fellBack ? 'warning' : 'info'}
                label={`Observer: ${observer.settings.mode}${observer.stats ? ` · Live ${observer.stats.liveReports} ok / ${observer.stats.liveFailures} failed${observer.stats.fallbackLooks ? ` · ${observer.stats.fallbackLooks} by /observe` : ''}${observer.stats.fellBack ? ' (Live paused)' : ''}` : ''}`}
              />
            )}
            {used && (
              <Chip
                size="small"
                variant="outlined"
                color={used.remaining !== null && used.remaining <= used.verifyReserve ? 'warning' : 'default'}
                label={
                  used.limit === null
                    ? `AI requests: ${used.used}`
                    : `AI requests: ${used.used} of ${used.limit} (${used.verifyReserve} kept for checks)`
                }
              />
            )}
          </Stack>
        </Stack>

        {/* Directional guidance: straight from the approved workflow. */}
        <Alert severity="info" icon={false}>
          {showSetup && setup && (
            <Typography variant="body2" sx={{ mb: 1 }}>
              <strong>Start position:</strong> {setup}
            </Typography>
          )}
          <AlertTitle sx={{ mb: 0 }}>
            Step {stepNumber} of {total}: {step.title}
          </AlertTitle>
          {step.instruction}
        </Alert>

        {!open ? (
          <Button variant="contained" size="large" onClick={() => setOpen(true)}>
            Turn on camera
          </Button>
        ) : camera.problem ? (
          <Alert severity="warning">{CAMERA_PROBLEMS[camera.problem]}</Alert>
        ) : (
          <Box sx={{ position: 'relative', width: '100%', maxWidth: 640, mx: 'auto' }}>
            {/* Only the picture is mirrored (front camera); boxes are placed for it and labels stay readable. */}
            <Box component="video" ref={videoRef} muted playsInline autoPlay aria-label="Camera view" sx={{ display: 'block', width: '100%', borderRadius: 1, bgcolor: 'common.black', transform: mirrored ? 'scaleX(-1)' : undefined }} />
            <GuidanceLayer scene={scene} mirrored={mirrored} tracker={tracker} capturedAt={placed?.capturedAt ?? -Infinity} />
            {!camera.ready && (
              <CircularProgress aria-label="Opening camera" sx={{ position: 'absolute', top: '45%', left: '45%' }} />
            )}
          </Box>
        )}

        {open && camera.ready && (
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <FormControlLabel
              control={<Switch checked={auto} disabled={!!budgetOut} onChange={(e) => setAuto(e.target.checked)} />}
              label={looking ? 'Looking…' : auto ? 'Watching: looks on changes, and every so often' : 'Watching paused'}
            />
            <Button
              size="small"
              startIcon={looking ? <CircularProgress size={14} /> : <CenterFocusStrong />}
              disabled={looking || checking || !!budgetOut}
              onClick={() => heartbeat.current?.lookNow()}
            >
              Look now
            </Button>
          </Stack>
        )}

        {budgetOut && (
          <Alert severity="warning">
            <AlertTitle>Live observation stopped</AlertTitle>
            {budgetOut} You can still check each step with the button below while requests remain.
          </Alert>
        )}
        {hint && <Alert severity="warning">{hint}</Alert>}

        {observation && (
          <Stack spacing={0.5} aria-live="polite">
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Chip size="small" color={PHASE[observation.phase].color} label={PHASE[observation.phase].label} />
              <Typography variant="body2" color="text.secondary">
                Advisory: only “Check my step” approves a step.
              </Typography>
            </Stack>
            <Typography variant="body2">
              <strong>I see:</strong> {observation.observedState}
            </Typography>
            {observation.change && (
              <Typography variant="body2">
                <strong>Action since last look:</strong> {observation.change}
              </Typography>
            )}
          </Stack>
        )}
        {advice && (
          <Alert severity={advice.severity} role="status">
            <AlertTitle>{advice.title}</AlertTitle>
            {advice.text}
          </Alert>
        )}

        {open && camera.ready && (
          <Stack spacing={1}>
            {manual.map((m) => (
              <FormControlLabel
                key={m.id}
                control={
                  <Switch
                    checked={confirmed.includes(m.id)}
                    onChange={() =>
                      setTicked({
                        stepId: step.id,
                        ids: confirmed.includes(m.id) ? confirmed.filter((x) => x !== m.id) : [...confirmed, m.id],
                      })
                    }
                  />
                }
                label={m.text}
              />
            ))}
            <Button
              variant="contained"
              color="success"
              size="large"
              startIcon={checking ? <CircularProgress size={16} color="inherit" /> : <TaskAlt />}
              // Waits for a look in progress, so a check and an observation never overlap.
              disabled={checking || looking || confirmed.length < manual.length}
              onClick={() => void check().catch((e: unknown) => setHint(e instanceof Error ? e.message : 'The check failed.'))}
            >
              {checking ? 'Checking…' : 'Check my step'}
            </Button>
            <Typography variant="caption" color="text.secondary">
              Takes a photo now and checks it against the manual. Only an approved check moves you on.
            </Typography>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
