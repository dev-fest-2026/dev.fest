'use client';
import { useEffect, useState } from 'react';
import NextLink from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import ArrowBack from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { STAFF_ROLES, updateTaskSchema, type PublishProblems, type TaskDetail } from '@guidelens/shared';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PageHeader } from '@/components/PageHeader';
import { StatusChip } from '@/components/StatusChip';
import { ApiError } from '@/lib/api';
import { useDeleteTask, useTask, useTaskActions } from '@/lib/tasks';
import { AuthGate } from '@/components/AuthGate';
import { AddStepForm } from '../_components/AddStepForm';
import { IssueList } from '../_components/IssueList';
import { ManualPanel, manualUrl } from '../_components/ManualPanel';
import { StepCard } from '../_components/StepCard';

const backLink = (
  <Link component={NextLink} href="/admin/tasks" underline="hover" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
    <ArrowBack fontSize="small" aria-hidden />
    Tasks
  </Link>
);

export default function TaskEditorPage() {
  return (
    <AuthGate roles={STAFF_ROLES} notAllowed="The admin area is for instructors and admins.">
      <TaskEditor />
    </AuthGate>
  );
}

function TaskEditor() {
  const { id } = useParams<{ id: string }>();
  const task = useTask(id);

  if (task.isPending) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress aria-label="Loading task" />
      </Box>
    );
  }
  if (task.isError) {
    const notFound = task.error instanceof ApiError && task.error.status === 404;
    return (
      <>
        <PageHeader before={backLink} title={notFound ? 'Task not found' : 'Could not load the task'} />
        <Alert
          severity={notFound ? 'info' : 'error'}
          action={
            notFound ? undefined : (
              <Button color="inherit" size="small" onClick={() => void task.refetch()}>
                Retry
              </Button>
            )
          }
        >
          {notFound ? 'It may have been deleted.' : task.error.message}
        </Alert>
      </>
    );
  }
  // key: remount the editor's local form state when another task loads.
  return <Editor key={task.data.id} task={task.data} />;
}

function Editor({ task }: { task: TaskDetail }) {
  const router = useRouter();
  const actions = useTaskActions(task.id);
  const deleteTask = useDeleteTask();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const locked = task.status !== 'draft';

  // A publish refusal lists what was missing; once steps change it may no longer hold.
  const resetPublish = actions.publish.reset;
  const stepCount = task.steps.length;
  useEffect(() => resetPublish(), [stepCount, resetPublish]);

  const statusAction = actions.publish.error ?? actions.toDraft.error ?? actions.archive.error;
  const problems =
    statusAction instanceof ApiError && statusAction.status === 422
      ? (statusAction.body as PublishProblems).problems
      : null;
  const busy = actions.publish.isPending || actions.toDraft.isPending || actions.archive.isPending;

  const headerActions =
    task.status === 'draft' ? (
      <>
        <Button variant="outlined" color="error" onClick={() => setConfirmDelete(true)} disabled={busy}>
          Delete
        </Button>
        <Button variant="contained" onClick={() => setConfirmPublish(true)} disabled={busy}>
          Publish
        </Button>
      </>
    ) : task.status === 'published' ? (
      <>
        <Button variant="outlined" onClick={() => actions.archive.mutate(undefined)} disabled={busy}>
          Archive
        </Button>
        <Button variant="contained" onClick={() => actions.toDraft.mutate(undefined)} disabled={busy}>
          Unpublish to edit
        </Button>
      </>
    ) : (
      <Button variant="contained" onClick={() => actions.toDraft.mutate(undefined)} disabled={busy}>
        Restore to draft
      </Button>
    );

  const order = task.steps.map((s) => s.id);
  const manualUrlAt = task.ingestion ? (page: number) => manualUrl(task, page) : undefined;

  return (
    <>
      <PageHeader before={backLink} title={task.title} meta={<StatusChip status={task.status} />} actions={headerActions} />

      <Stack spacing={3}>
        {problems ? (
          <Alert severity="warning" onClose={() => actions.publish.reset()}>
            <AlertTitle>Not ready to publish</AlertTitle>
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </Box>
          </Alert>
        ) : statusAction ? (
          <Alert severity="error">{statusAction.message}</Alert>
        ) : null}

        {task.status === 'published' && (
          <Alert severity="info">Interns can see this task. Unpublish it to make changes.</Alert>
        )}
        {task.status === 'archived' && (
          <Alert severity="info">This task is archived and hidden from interns. Restore it to draft to edit it.</Alert>
        )}

        <DetailsSection task={task} locked={locked} />

        <ManualPanel task={task} locked={locked} />

        <Box component="section" aria-labelledby="steps-heading">
          <Typography id="steps-heading" variant="h6" component="h2" sx={{ mb: 2 }}>
            Steps ({task.steps.length})
          </Typography>
          <Stack spacing={2}>
            {!locked && <IssueList issues={task.issues} />}
            {task.steps.length === 0 && (
              <Typography color="text.secondary">No steps yet. Generate them from a manual above, or add the first step below.</Typography>
            )}
            {task.steps.map((step) => (
              <StepCard key={step.id} taskId={task.id} step={step} order={order} locked={locked} manualUrlAt={manualUrlAt} />
            ))}
            {!locked && <AddStepForm taskId={task.id} nextNumber={task.steps.length + 1} manualUrlAt={manualUrlAt} />}
          </Stack>
        </Box>
      </Stack>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this task?"
        confirmLabel="Delete task"
        pending={deleteTask.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          deleteTask.mutate(task.id, { onSuccess: () => router.replace('/admin/tasks') })
        }
      >
        “{task.title}” and all its steps will be deleted. This can’t be undone.
        {deleteTask.error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {deleteTask.error.message}
          </Alert>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmPublish}
        title="Publish this task?"
        confirmLabel="I checked it, publish"
        destructive={false}
        pending={actions.publish.isPending}
        onClose={() => setConfirmPublish(false)}
        onConfirm={() => actions.publish.mutate(undefined, { onSettled: () => setConfirmPublish(false) })}
      >
        Interns will follow these steps and be checked against these criteria. Confirm that you compared every step,
        quantity and warning with the manual, and resolved the warnings above.
      </ConfirmDialog>
    </>
  );
}

function DetailsSection({ task, locked }: { task: TaskDetail; locked: boolean }) {
  const { update } = useTaskActions(task.id);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [titleError, setTitleError] = useState<string>();
  const dirty = title !== task.title || description !== task.description;

  async function save() {
    const parsed = updateTaskSchema.safeParse({ title, description });
    if (!parsed.success) {
      setTitleError(parsed.error.issues.find((i) => i.path[0] === 'title')?.message);
      return;
    }
    setTitleError(undefined);
    await update.mutateAsync(parsed.data).catch(() => undefined);
  }

  return (
    <Paper variant="outlined" component="section" aria-labelledby="details-heading" sx={{ p: 3 }}>
      <Typography id="details-heading" variant="h6" component="h2" sx={{ mb: 2 }}>
        Details
      </Typography>
      <Stack spacing={2}>
        {update.error && <Alert severity="error">{update.error.message}</Alert>}
        <TextField
          label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          fullWidth
          disabled={locked || update.isPending}
          error={!!titleError}
          helperText={titleError}
        />
        <TextField
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          fullWidth
          multiline
          minRows={2}
          disabled={locked || update.isPending}
        />
        {!locked && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button
              disabled={!dirty || update.isPending}
              onClick={() => {
                setTitle(task.title);
                setDescription(task.description);
                setTitleError(undefined);
              }}
            >
              Discard
            </Button>
            <Button
              variant="contained"
              disabled={!dirty || update.isPending}
              onClick={() => void save()}
              startIcon={update.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              Save details
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
