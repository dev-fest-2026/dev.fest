'use client';
import { useState } from 'react';
import NextLink from 'next/link';
import { useParams } from 'next/navigation';
import ArrowBack from '@mui/icons-material/ArrowBack';
import NavigateBefore from '@mui/icons-material/NavigateBefore';
import NavigateNext from '@mui/icons-material/NavigateNext';
import PhotoCamera from '@mui/icons-material/PhotoCamera';
import Videocam from '@mui/icons-material/Videocam';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Attempt, MediaAsset, Submission, TaskStep, VerificationResult } from '@guidelens/shared';
import { AuthGate } from '@/components/AuthGate';
import { CameraDialog, type CaptureMode } from '@/components/camera/CameraDialog';
import { LiveGuide } from '@/components/live/LiveGuide';
import { useVoice } from '@/components/live/useVoice';
import { MediaTile } from '@/components/media/MediaTile';
import { PageHeader } from '@/components/PageHeader';
import { StatusChip } from '@/components/StatusChip';
import { ApiError, uploadFile, withRetry } from '@/lib/api';
import {
  approvedCount,
  inProgress,
  latestCompleted,
  useMyAttempts,
  useStartAttempt,
  useSubmitStep,
  useVerifyStep,
} from '@/lib/attempts';
import { useTask } from '@/lib/tasks';

const backLink = (
  <Link component={NextLink} href="/" underline="hover" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
    <ArrowBack fontSize="small" aria-hidden />
    Your tasks
  </Link>
);

export default function InternTaskPage() {
  return (
    <AuthGate roles={['intern']} notAllowed="This app is for interns. Staff use the admin area.">
      <TaskRun />
    </AuthGate>
  );
}

function TaskRun() {
  const { id } = useParams<{ id: string }>();
  const task = useTask(id);
  const attempts = useMyAttempts(id);
  const start = useStartAttempt();

  if (attempts.isPending || (task.isPending && !inProgress(attempts.data, id))) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress aria-label="Loading task" />
      </Box>
    );
  }
  // An attempt runs on its own pinned version, so it keeps working if the task is unpublished.
  // key: a new attempt starts again from its current step.
  const attempt = inProgress(attempts.data, id) ?? latestCompleted(attempts.data, id);
  if (attempt) return <Steps key={attempt.id} attempt={attempt} setup={task.data?.description || null} />;

  const loadError = task.error ?? attempts.error;
  if (loadError) {
    const notFound = loadError instanceof ApiError && loadError.status === 404;
    return (
      <>
        <PageHeader before={backLink} title={notFound ? 'Task not found' : 'Could not load the task'} />
        <Alert
          severity={notFound ? 'info' : 'error'}
          action={
            notFound ? undefined : (
              <Button color="inherit" size="small" onClick={() => void Promise.all([task.refetch(), attempts.refetch()])}>
                Retry
              </Button>
            )
          }
        >
          {notFound ? 'It may have been unpublished.' : loadError.message}
        </Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader before={backLink} title={task.data!.title} />
      <Stack spacing={2}>
        {task.data!.description && <Typography>{task.data!.description}</Typography>}
        <Typography color="text.secondary">
          {task.data!.steps.length} steps. For each step, take a photo to show it’s done. GuideLens checks it
          against the manual.
        </Typography>
        {start.error && <Alert severity="error">{start.error.message}</Alert>}
        <Button
          variant="contained"
          size="large"
          onClick={() => start.mutate(id)}
          disabled={start.isPending}
          startIcon={start.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          Start task
        </Button>
      </Stack>
    </>
  );
}

function Steps({ attempt, setup }: { attempt: Attempt; setup: string | null }) {
  const submit = useSubmitStep(attempt.id);
  const verify = useVerifyStep(attempt.id);
  const restart = useStartAttempt();
  const [result, setResult] = useState<VerificationResult | null>(null);
  const steps = attempt.steps;
  const firstOpen = Math.max(0, steps.findIndex((s) => s.id === attempt.currentStepId));
  const [index, setIndex] = useState(attempt.currentStepId ? firstOpen : steps.length - 1);
  const [camera, setCamera] = useState<CaptureMode | null>(null);
  const voice = useVoice();

  const step = steps[index]!;
  const submission = attempt.submissions.find((s) => s.stepId === step.id);
  const approved = approvedCount(attempt);
  const done = attempt.status === 'completed';

  async function useFile(file: File, onProgress: (fraction: number) => void) {
    const asset = await withRetry(() => uploadFile<MediaAsset>('/media', file, onProgress));
    await submit.mutateAsync({ stepId: step.id, mediaId: asset.id });
    setResult(null);
  }

  const current = steps.findIndex((s) => s.id === attempt.currentStepId);

  /** Live camera: the photo becomes the current step's proof, then the formal check runs. */
  async function checkLive(file: File, confirmedManualChecks: string[]) {
    const stepId = steps[current]!.id;
    const asset = await withRetry(() => uploadFile<MediaAsset>('/media', file));
    await submit.mutateAsync({ stepId, mediaId: asset.id });
    const checked = await verify.mutateAsync({ stepId, confirmedManualChecks });
    showResult(checked, current + 1);
  }

  async function check(confirmedManualChecks: string[]) {
    const checked = await verify.mutateAsync({ stepId: step.id, confirmedManualChecks });
    showResult(checked, index + 1);
  }

  /** Shows and says the check result; an approval moves to the next step. */
  function showResult(checked: VerificationResult, stepNumber: number) {
    setResult(checked);
    const next = steps.findIndex((s) => s.id === checked.attempt.currentStepId);
    if (checked.outcome === 'APPROVED' && next >= 0) setIndex(next);
    if (checked.outcome !== 'APPROVED') voice.voice.say(checked.message, 'interrupt');
    else if (checked.attempt.status === 'completed') voice.voice.say(`Step ${stepNumber} done. Task complete. Well done.`, 'interrupt');
    else voice.voice.say(`Step ${stepNumber} done.`, 'interrupt');
  }

  function go(to: number) {
    setIndex(to);
    setResult(null);
    verify.reset();
  }

  return (
    <>
      <PageHeader before={backLink} title={attempt.taskTitle} />
      <Stack spacing={3}>
        <Box>
          <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="body2">
              Step {index + 1} of {steps.length}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {approved} approved
            </Typography>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={(approved / steps.length) * 100}
            aria-label={`${approved} of ${steps.length} steps approved`}
          />
        </Box>

        {done && (
          <Alert
            severity="success"
            action={
              <Button color="inherit" size="small" disabled={restart.isPending} onClick={() => restart.mutate(attempt.taskId)}>
                Start again
              </Button>
            }
          >
            <AlertTitle>Task complete</AlertTitle>
            Every step is approved.
          </Alert>
        )}
        {restart.error && <Alert severity="error">{restart.error.message}</Alert>}
        {result && <ResultAlert result={result} />}
        {verify.error && <Alert severity="error">{verify.error.message}</Alert>}
        {submit.error && <Alert severity="error">{submit.error.message}</Alert>}

        {current >= 0 && (
          <LiveGuide
            attemptId={attempt.id}
            step={steps[current]!}
            stepNumber={current + 1}
            total={steps.length}
            setup={setup}
            showSetup={approved === 0}
            checking={verify.isPending || submit.isPending}
            onCheck={checkLive}
            voice={voice}
          />
        )}

        <StepCard
          key={step.id}
          step={step}
          submission={submission}
          isCurrent={step.id === attempt.currentStepId}
          checking={verify.isPending}
          onCapture={setCamera}
          onCheck={(confirmed) => void check(confirmed).catch(() => undefined)}
        />

        <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
          <Button startIcon={<NavigateBefore />} disabled={index === 0} onClick={() => go(index - 1)}>
            Previous step
          </Button>
          <Button endIcon={<NavigateNext />} disabled={index === steps.length - 1} onClick={() => go(index + 1)}>
            Next step
          </Button>
        </Stack>
      </Stack>

      {camera && (
        <CameraDialog
          open
          title={`Step ${index + 1}: ${step.title}`}
          initialMode={camera}
          onClose={() => setCamera(null)}
          onUse={useFile}
        />
      )}
    </>
  );
}

const RESULT_ALERT: Record<VerificationResult['outcome'], { severity: 'success' | 'warning' | 'info'; title: string }> = {
  APPROVED: { severity: 'success', title: 'Step approved' },
  REJECTED: { severity: 'warning', title: 'Not right yet' },
  INSUFFICIENT_EVIDENCE: { severity: 'info', title: 'Can’t see it clearly' },
  NEEDS_CONFIRMATION: { severity: 'info', title: 'Confirm the checks' },
};

function ResultAlert({ result }: { result: VerificationResult }) {
  const { severity, title } = RESULT_ALERT[result.outcome];
  return (
    <Alert severity={severity} role="status">
      <AlertTitle>{title}</AlertTitle>
      {result.outcome === 'APPROVED' && result.attempt.status !== 'completed'
        ? `Next: ${result.attempt.steps.find((s) => s.id === result.attempt.currentStepId)?.title ?? 'the next step'}.`
        : result.message}
    </Alert>
  );
}

const PROOF_TEXT: Record<Submission['status'], string> = {
  pending: 'Sent. Tap “Check my step” to have it checked.',
  approved: 'Approved. This step is done.',
  rejected: 'Not approved. Read the note and take it again.',
};

function StepCard({
  step,
  submission,
  isCurrent,
  checking,
  onCapture,
  onCheck,
}: {
  step: TaskStep;
  submission: Submission | undefined;
  isCurrent: boolean;
  checking: boolean;
  onCapture: (mode: CaptureMode) => void;
  onCheck: (confirmedManualChecks: string[]) => void;
}) {
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const canCapture = submission?.status !== 'approved';
  const retake = !!submission;
  const isVideo = submission?.media.kind === 'video';
  // Ids follow the API's convention: m1, m2… by position (StepContext.manualChecks).
  const manual = step.manualChecks.map((text, i) => ({ id: `m${i + 1}`, text }));
  const canCheck = isCurrent && submission?.status === 'pending' && !isVideo;
  const toggle = (id: string) =>
    setConfirmed((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  return (
    <Paper variant="outlined" component="section" aria-labelledby="step-title" sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Typography id="step-title" variant="h6" component="h2">
          {step.title}
        </Typography>
        <Typography sx={{ whiteSpace: 'pre-line' }}>{step.instruction}</Typography>
        {step.expectedResult && (
          <Alert severity="info">
            <AlertTitle>What “done” looks like</AlertTitle>
            {step.expectedResult}
          </Alert>
        )}

        {step.media.length > 0 && (
          <>
            <Typography variant="subtitle2" component="h3">
              Reference
            </Typography>
            <Stack spacing={2}>
              {step.media.map((asset) => (
                <MediaTile key={asset.id} asset={asset} />
              ))}
            </Stack>
          </>
        )}

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle2" component="h3">
            Your proof
          </Typography>
          {submission && <StatusChip status={submission.status} />}
        </Stack>
        {submission ? (
          <>
            <Typography variant="body2" color="text.secondary">
              {isVideo && submission.status === 'pending'
                ? 'Sent. Your instructor will check the video.'
                : PROOF_TEXT[submission.status]}
            </Typography>
            {submission.reviewerNote && (
              <Alert severity={submission.status === 'rejected' ? 'warning' : 'info'}>
                <AlertTitle>{submission.status === 'rejected' ? 'What to fix' : 'Note'}</AlertTitle>
                {submission.reviewerNote}
              </Alert>
            )}
            <MediaTile asset={submission.media} />
          </>
        ) : (
          <Typography variant="body2" color="text.secondary">
            Nothing sent yet. Take a photo or a short video that shows this step is done.
          </Typography>
        )}

        {canCheck && (
          <Stack spacing={1}>
            {manual.length > 0 && (
              <FormGroup>
                <Typography variant="body2" color="text.secondary">
                  The camera can’t see these. Tick each one you did:
                </Typography>
                {manual.map((m) => (
                  <FormControlLabel
                    key={m.id}
                    control={<Checkbox checked={confirmed.includes(m.id)} onChange={() => toggle(m.id)} />}
                    label={m.text}
                  />
                ))}
              </FormGroup>
            )}
            <Button
              variant="contained"
              color="success"
              disabled={checking || confirmed.length < manual.length}
              onClick={() => onCheck(confirmed)}
              startIcon={checking ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              {checking ? 'Checking…' : 'Check my step'}
            </Button>
          </Stack>
        )}

        {canCapture && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Button variant="contained" fullWidth startIcon={<PhotoCamera />} onClick={() => onCapture('photo')}>
              {retake ? 'Retake photo' : 'Take photo'}
            </Button>
            <Button variant="outlined" fullWidth startIcon={<Videocam />} onClick={() => onCapture('video')}>
              {retake ? 'Record again' : 'Record video'}
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
