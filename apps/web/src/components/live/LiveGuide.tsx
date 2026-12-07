'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import CenterFocusStrong from '@mui/icons-material/CenterFocusStrong';
import TaskAlt from '@mui/icons-material/TaskAlt';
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
import type { ObservationPhase, ObservationResult, ObserveTrigger, StepMemory, TaskStep } from '@guidelens/shared';
import { ApiError } from '@/lib/api';
import { useAiUsage, useObserveStep } from '@/lib/attempts';
import { measureQuality } from '../camera/quality';
import { CAMERA_PROBLEMS, useCamera } from '../camera/useCamera';
import { changedShare, motion, THUMB_H, THUMB_W, type Thumb } from './change';
import { lookSettingsFromEnv, nextLook } from './schedule';

/**
 * Hybrid heartbeat (schedule.ts): a look when the picture really changes (drift and light ignored,
 * change.ts), to confirm a mistake, periodically when nothing was seen for a while, and slowly
 * while the scene keeps moving. It pauses while a step is being checked. Directional guidance
 * comes from the approved workflow text; no model call is made to repeat it.
 */
const SAMPLE_MS = 400;
const SETTINGS = lookSettingsFromEnv();
/** Streak keys of a mistake the server saw but has not confirmed yet (decide.ts). */
const UNCONFIRMED_MISTAKE = /^(KNOWN|PREMATURE|UNEXPECTED|VIOLATED):/;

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

/** A mistake was seen but not confirmed yet: it needs another look before it is said. */
const needsConfirmation = (memory: StepMemory | null) =>
  !!memory?.streak && !memory.streak.confirmed && UNCONFIRMED_MISTAKE.test(memory.streak.key);

function jpeg(video: HTMLVideoElement, maxWidth: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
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

type Advice = { severity: 'info' | 'warning' | 'error' | 'success'; title: string; text: string };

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
}

export function LiveGuide({ attemptId, step, stepNumber, total, setup, showSetup, checking, onCheck }: LiveGuideProps) {
  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(true);
  // Tagged with their step, so a new step simply shows nothing until it is observed.
  const [lastObservation, setObservation] = useState<ObservationResult | null>(null);
  const [lastAdvice, setAdvice] = useState<(Advice & { stepId: string }) | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [budgetOut, setBudgetOut] = useState<string | null>(null);
  const [ticked, setTicked] = useState<{ stepId: string; ids: string[] }>({ stepId: step.id, ids: [] });
  const observation = lastObservation?.stepId === step.id ? lastObservation : null;
  const advice = lastAdvice?.stepId === step.id ? lastAdvice : null;
  const confirmed = ticked.stepId === step.id ? ticked.ids : [];
  const { videoRef, ...camera } = useCamera(open);
  const observe = useObserveStep(attemptId);
  const usage = useAiUsage();

  const canvas = useRef<HTMLCanvasElement | null>(null);
  const memory = useRef<StepMemory | null>(null);
  const previous = useRef<Thumb | null>(null);
  const observed = useRef<Thumb | null>(null);
  const lastPhase = useRef<ObservationPhase | undefined>(undefined);
  /** Looks in a row that brought nothing new: periodic looks back off while it grows. */
  const repeats = useRef(0);
  /** Mirrors `checking` for the sampling timer: no observation while a step is being checked. */
  const paused = useRef(checking);
  const movedAt = useRef(0);
  const lastCall = useRef(0);
  const busy = useRef(false);
  const stepId = useRef(step.id);

  // A new step starts with a clean memory; the picture at that moment is its baseline.
  useEffect(() => {
    stepId.current = step.id;
    memory.current = null;
    lastPhase.current = undefined;
    repeats.current = 0;
    observed.current = previous.current;
  }, [step.id]);

  useEffect(() => {
    paused.current = checking;
    // After a check the timer starts counting the gap again, so the next look sees the new step.
    if (!checking) lastCall.current = Date.now();
  }, [checking]);

  /**
   * The one way any trigger (change, confirm, periodic, moving, manual) reaches Gemini: one look at
   * a time (claimed before the first await), none during a check, and the API's budget applies.
   */
  const look = useCallback(async (trigger: ObserveTrigger, moving: boolean) => {
    const video = videoRef.current;
    if (!video?.videoWidth || busy.current || paused.current) return;
    busy.current = true;
    try {
      const quality = measureQuality(video, video.videoWidth, video.videoHeight);
      if (quality.tooDark || quality.blurry) {
        // No call for a frame the model could not judge anyway. While moving, the next sharp
        // sample is taken instead (the timer tries again in a moment), so no hint is needed.
        if (!moving || quality.tooDark) setHint(quality.tooDark ? 'Too dark: add light.' : 'Blurry: hold still for a moment.');
        return;
      }
      setHint(null);
      const blob = await jpeg(video, 640, 0.75);
      if (!blob || paused.current) return; // a check may have started meanwhile
      lastCall.current = Date.now();
      const snapshot = canvas.current ? sample(video, canvas.current) : null;
      const forStep = stepId.current;
      const result = await observe.mutateAsync({
        stepId: forStep,
        frame: await base64(blob),
        memory: memory.current,
        trigger,
        moving,
      });
      if (stepId.current !== forStep) return; // the step was approved meanwhile
      const nothingNew = trigger !== 'CHANGE' && !result.change && result.phase === lastPhase.current;
      repeats.current = nothingNew ? repeats.current + 1 : 0;
      observed.current = snapshot;
      memory.current = result.memory;
      lastPhase.current = result.phase;
      setObservation(result);
      setAdvice((before) => {
        const advice = nextAdvice(before?.stepId === forStep ? before : null, result);
        return advice && { ...advice, stepId: forStep };
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setBudgetOut(error.message);
        setAuto(false);
      } else if (!(error instanceof ApiError && error.status === 409)) {
        setHint(error instanceof Error ? error.message : 'The observation failed.');
      }
    } finally {
      busy.current = false;
    }
  }, [observe, videoRef]);

  // Change detection on tiny grey thumbnails: no network, no model.
  useEffect(() => {
    if (!open || !camera.ready) return;
    canvas.current ??= document.createElement('canvas');
    const id = window.setInterval(() => {
      const video = videoRef.current;
      if (!video?.videoWidth || !canvas.current) return;
      const now = Date.now();
      const current = sample(video, canvas.current);
      if (previous.current && motion(current, previous.current) > SETTINGS.motionLevel) movedAt.current = now;
      previous.current = current;
      observed.current ??= current; // baseline when the camera opens: no call for the first picture
      if (!auto || budgetOut || paused.current || busy.current) return;
      const decision = nextLook(
        {
          now,
          lastLookAt: lastCall.current,
          lastMotionAt: movedAt.current,
          changedShare: changedShare(observed.current, current),
          mistakePending: needsConfirmation(memory.current),
          repeats: repeats.current,
          phase: lastPhase.current,
        },
        SETTINGS,
      );
      if (decision.look) void look(decision.trigger, decision.moving);
    }, SAMPLE_MS);
    return () => window.clearInterval(id);
  }, [open, camera.ready, auto, budgetOut, look, videoRef]);

  async function check() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const blob = await jpeg(video, 1280, 0.9);
    if (!blob) return;
    await onCheck(new File([blob], `step-${stepNumber}-${Date.now()}.jpg`, { type: 'image/jpeg' }), confirmed);
  }

  const track = camera.stream?.getVideoTracks()[0];
  const mirrored = track?.getSettings().facingMode !== 'environment';
  const manual = step.manualChecks.map((text, i) => ({ id: `m${i + 1}`, text }));
  const used = usage.data;

  return (
    <Paper variant="outlined" component="section" aria-labelledby="live-title" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Typography id="live-title" variant="h6" component="h2">
            Live guidance
          </Typography>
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
          <Box sx={{ position: 'relative', width: '100%', maxWidth: 640, mx: 'auto', transform: mirrored ? 'scaleX(-1)' : undefined }}>
            <Box component="video" ref={videoRef} muted playsInline autoPlay aria-label="Camera view" sx={{ display: 'block', width: '100%', borderRadius: 1, bgcolor: 'common.black' }} />
            {observation?.highlights.map((h, i) => (
              <Box
                key={i}
                aria-hidden
                sx={{
                  position: 'absolute',
                  top: `${h.box2d[0] / 10}%`,
                  left: `${h.box2d[1] / 10}%`,
                  height: `${(h.box2d[2] - h.box2d[0]) / 10}%`,
                  width: `${(h.box2d[3] - h.box2d[1]) / 10}%`,
                  border: 2,
                  borderColor: 'success.light',
                  borderRadius: 1,
                  pointerEvents: 'none',
                }}
              />
            ))}
            {!camera.ready && (
              <CircularProgress aria-label="Opening camera" sx={{ position: 'absolute', top: '45%', left: '45%' }} />
            )}
          </Box>
        )}

        {open && camera.ready && (
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <FormControlLabel
              control={<Switch checked={auto} disabled={!!budgetOut} onChange={(e) => setAuto(e.target.checked)} />}
              label={observe.isPending ? 'Looking…' : auto ? 'Watching: looks on changes, and every so often' : 'Watching paused'}
            />
            <Button
              size="small"
              startIcon={observe.isPending ? <CircularProgress size={14} /> : <CenterFocusStrong />}
              disabled={observe.isPending || checking || !!budgetOut}
              onClick={() => void look('MANUAL', false)}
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
              disabled={checking || observe.isPending || confirmed.length < manual.length}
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

/** What to tell the person after an observation; a correction stays until the state changes. */
function nextAdvice(before: Advice | null, result: ObservationResult): Advice | null {
  const wasMistake = before?.severity === 'error';
  if (result.phase === 'MISTAKE')
    return result.message ? { severity: 'error', title: 'Fix this', text: result.message } : before;
  if (wasMistake) return { severity: 'success', title: 'Corrected', text: 'That’s fixed. Carry on with this step.' };
  if (result.phase === 'READY_TO_VERIFY')
    return { severity: 'success', title: 'Looks done', text: 'Hold still and tap “Check my step”.' };
  if (result.phase === 'UNCERTAIN' && result.message)
    return { severity: 'warning', title: 'Can’t see it clearly', text: result.message };
  return null;
}
