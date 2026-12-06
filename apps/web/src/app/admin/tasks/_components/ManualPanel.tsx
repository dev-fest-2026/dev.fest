'use client';
import { useState } from 'react';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { MediaAsset, TaskDetail } from '@guidelens/shared';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MediaUploader } from '@/components/media/MediaUploader';
import { ApiError, apiUrl } from '@/lib/api';
import { useTaskActions } from '@/lib/tasks';

/** Where the task's source manual can be opened, optionally at a page (browser PDF viewers read `#page=`). */
export function manualUrl(task: TaskDetail, page?: number | null): string | null {
  const id = task.ingestion?.sourceMediaId;
  if (!id) return null;
  return apiUrl(`/api/media/${id}/content`) + (page ? `#page=${page}` : '');
}

/**
 * Knowledge ingestion entry point (docs/ARCHITECTURE.md §6.1): upload a PDF manual and let
 * Gemini draft the steps. The draft replaces the task's steps only after the author confirms,
 * and is never published automatically.
 */
export function ManualPanel({ task, locked }: { task: TaskDetail; locked: boolean }) {
  const { generate } = useTaskActions(task.id);
  const [uploaded, setUploaded] = useState<MediaAsset | null>(null);
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const state = task.ingestion;
  const processing = generate.isPending || state?.status === 'processing';

  // A new upload wins; otherwise regenerate from the manual used last time.
  const source = uploaded
    ? { id: uploaded.id, name: uploaded.originalFilename ?? 'the uploaded manual' }
    : state
      ? { id: state.sourceMediaId, name: state.sourceFilename ?? 'the manual' }
      : null;

  function start(mediaId: string) {
    if (task.steps.length > 0) setConfirmFor(mediaId);
    else run(mediaId, false);
  }
  function run(mediaId: string, replaceSteps: boolean) {
    setConfirmFor(null);
    generate.mutate({ mediaId, replaceSteps }, { onSuccess: () => setUploaded(null) });
  }

  const sourceLink = manualUrl(task);

  return (
    <Paper variant="outlined" component="section" aria-labelledby="manual-heading" sx={{ p: 3 }}>
      <Typography id="manual-heading" variant="h6" component="h2" sx={{ mb: 0.5 }}>
        Generate steps from a manual
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Upload the assembly manual as a PDF. GuideLens drafts the steps, what to check in each photo and the common
        mistakes. You review and edit every step before publishing.
      </Typography>

      <Stack spacing={2}>
        {sourceLink && state && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <PictureAsPdfOutlined fontSize="small" color="action" aria-hidden />
            <Typography variant="body2">
              Source manual:{' '}
              <Link href={sourceLink} target="_blank" rel="noopener">
                {state.sourceFilename ?? 'Open manual'}
              </Link>
            </Typography>
          </Stack>
        )}

        {processing ? (
          <Box role="status">
            <Typography variant="body2" sx={{ mb: 1 }}>
              Reading the manual and drafting the steps… This can take a minute or two.
            </Typography>
            <LinearProgress aria-label="Generating steps" />
          </Box>
        ) : generate.error ? (
          <Alert
            severity="error"
            action={
              source && generate.error instanceof ApiError && generate.error.status === 502 ? (
                <Button color="inherit" size="small" onClick={() => start(source.id)}>
                  Try again
                </Button>
              ) : undefined
            }
          >
            <AlertTitle>The steps could not be generated</AlertTitle>
            {generate.error.message}
          </Alert>
        ) : state?.status === 'failed' ? (
          <Alert
            severity="error"
            action={
              state.retryable && !locked ? (
                <Button color="inherit" size="small" onClick={() => start(state.sourceMediaId)}>
                  Try again
                </Button>
              ) : undefined
            }
          >
            <AlertTitle>The last generation failed</AlertTitle>
            {state.error}
          </Alert>
        ) : state?.status === 'ready' && state.usedFallback ? (
          <Alert
            severity="warning"
            action={
              !locked ? (
                <Button color="inherit" size="small" onClick={() => start(state.sourceMediaId)}>
                  Generate again
                </Button>
              ) : undefined
            }
          >
            <AlertTitle>Expert review needed</AlertTitle>
            The main AI model was busy, so a lighter backup model ({state.model}) drafted these steps. It often misses
            details shown only in diagrams. Check every step against the manual, or generate again later.
          </Alert>
        ) : state?.status === 'ready' ? (
          <Alert severity="success">
            Steps drafted from {state.sourceFilename ?? 'the manual'}. Check every step, its photo checks and page
            references before publishing.
          </Alert>
        ) : null}

        {!locked && !processing && (
          <>
            {uploaded ? (
              <Alert severity="info">{uploaded.originalFilename ?? 'Manual'} passed the checks and is ready.</Alert>
            ) : (
              <MediaUploader kinds={['pdf']} label="Assembly manual (PDF)" onUploaded={(asset) => setUploaded(asset)} />
            )}
            {source && (
              <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                {uploaded && <Button onClick={() => setUploaded(null)}>Choose another file</Button>}
                <Button variant="contained" startIcon={<AutoAwesomeOutlined />} onClick={() => start(source.id)}>
                  {uploaded || !state ? 'Generate steps' : 'Generate again'}
                </Button>
              </Stack>
            )}
          </>
        )}
      </Stack>

      <ConfirmDialog
        open={confirmFor !== null}
        title="Replace the current steps?"
        confirmLabel="Replace steps"
        onClose={() => setConfirmFor(null)}
        onConfirm={() => confirmFor && run(confirmFor, true)}
      >
        This task has {task.steps.length} step{task.steps.length === 1 ? '' : 's'}. They and their reference media links
        will be replaced by the steps drafted from {source?.name}. This can’t be undone.
      </ConfirmDialog>
    </Paper>
  );
}
