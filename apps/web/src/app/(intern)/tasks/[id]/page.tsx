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
import CircularProgress from '@mui/material/CircularProgress';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Attempt, MediaAsset, Submission, TaskStep } from '@guidelens/shared';
import { AuthGate } from '@/components/AuthGate';
import { CameraDialog, type CaptureMode } from '@/components/camera/CameraDialog';
import { MediaTile } from '@/components/media/MediaTile';
import { PageHeader } from '@/components/PageHeader';
import { StatusChip } from '@/components/StatusChip';
import { ApiError, uploadFile, withRetry } from '@/lib/api';
import { inProgress, sentCount, useMyAttempts, useStartAttempt, useSubmitStep } from '@/lib/attempts';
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
  const attempt = inProgress(attempts.data, id);
  if (attempt) return <Steps key={attempt.id} attempt={attempt} />;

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
          {task.data!.steps.length} steps. For each step, take a photo or a short video to show it’s done. Your
          instructor checks it.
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

function Steps({ attempt }: { attempt: Attempt }) {
  const submit = useSubmitStep(attempt.id);
  const steps = attempt.steps;
  const firstOpen = Math.max(0, steps.findIndex((s) => s.id === attempt.currentStepId));
  const [index, setIndex] = useState(attempt.currentStepId ? firstOpen : steps.length - 1);
  const [camera, setCamera] = useState<CaptureMode | null>(null);

  const step = steps[index]!;
  const submission = attempt.submissions.find((s) => s.stepId === step.id);
  const sent = sentCount(attempt);
  const allSent = attempt.currentStepId === null;

  async function useFile(file: File, onProgress: (fraction: number) => void) {
    const asset = await withRetry(() => uploadFile<MediaAsset>('/media', file, onProgress));
    const updated = await submit.mutateAsync({ stepId: step.id, mediaId: asset.id });
    const next = steps.findIndex((s) => s.id === updated.currentStepId);
    if (next >= 0) setIndex(next);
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
              {sent} sent
            </Typography>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={(sent / steps.length) * 100}
            aria-label={`${sent} of ${steps.length} steps sent`}
          />
        </Box>

        {allSent && (
          <Alert severity="success">
            <AlertTitle>All steps sent</AlertTitle>
            Your instructor will check them. You can still retake any step that isn’t approved yet.
          </Alert>
        )}

        <StepCard step={step} submission={submission} onCapture={setCamera} />

        <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
          <Button startIcon={<NavigateBefore />} disabled={index === 0} onClick={() => setIndex(index - 1)}>
            Previous step
          </Button>
          <Button endIcon={<NavigateNext />} disabled={index === steps.length - 1} onClick={() => setIndex(index + 1)}>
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

const PROOF_TEXT: Record<Submission['status'], string> = {
  pending: 'Sent — waiting for review.',
  approved: 'Approved. This step is done.',
  rejected: 'Not approved. Read the note and take it again.',
};

function StepCard({
  step,
  submission,
  onCapture,
}: {
  step: TaskStep;
  submission: Submission | undefined;
  onCapture: (mode: CaptureMode) => void;
}) {
  const canCapture = submission?.status !== 'approved';
  const retake = !!submission;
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
              {PROOF_TEXT[submission.status]}
            </Typography>
            {submission.reviewerNote && (
              <Alert severity={submission.status === 'rejected' ? 'warning' : 'info'}>
                <AlertTitle>Note from your instructor</AlertTitle>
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
