'use client';
import NextLink from 'next/link';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import LinearProgress from '@mui/material/LinearProgress';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { TaskSummary } from '@guidelens/shared';
import { AuthGate } from '@/components/AuthGate';
import { PageHeader } from '@/components/PageHeader';
import { inProgress, sentCount, useMyAttempts } from '@/lib/attempts';
import { useTaskList } from '@/lib/tasks';

export default function InternHome() {
  return (
    <AuthGate roles={['intern']} notAllowed="This app is for interns. Staff use the admin area.">
      <TaskCards />
    </AuthGate>
  );
}

function TaskCards() {
  const tasks = useTaskList();
  const attempts = useMyAttempts();

  return (
    <>
      <PageHeader title="Your tasks" />
      {tasks.isPending ? (
        <Stack spacing={2}>
          {[0, 1].map((i) => (
            <Skeleton key={i} variant="rounded" sx={{ height: (theme) => theme.spacing(14) }} />
          ))}
        </Stack>
      ) : tasks.isError ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => void tasks.refetch()}>
              Retry
            </Button>
          }
        >
          {tasks.error.message}
        </Alert>
      ) : tasks.data.length === 0 ? (
        <Typography color="text.secondary">No tasks yet. Your instructor will publish them here.</Typography>
      ) : (
        <Stack spacing={2} component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {tasks.data.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} sent={sentCount(inProgress(attempts.data, task.id))} started={!!inProgress(attempts.data, task.id)} />
            </li>
          ))}
        </Stack>
      )}
    </>
  );
}

function TaskCard({ task, sent, started }: { task: TaskSummary; sent: number; started: boolean }) {
  return (
    <Card variant="outlined">
      <CardActionArea component={NextLink} href={`/tasks/${task.id}`}>
        <CardContent>
          <Typography variant="subtitle1" component="h2">
            {task.title}
          </Typography>
          {task.description && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {task.description}
            </Typography>
          )}
          <Typography variant="body2" color="text.secondary">
            {started ? `${sent} of ${task.stepCount} steps sent` : `${task.stepCount} steps`} ·{' '}
            <Typography component="span" variant="body2" color="primary">
              {started ? 'Continue' : 'Start task'}
            </Typography>
          </Typography>
          {started && (
            <LinearProgress
              variant="determinate"
              value={task.stepCount ? (sent / task.stepCount) * 100 : 0}
              aria-label={`${sent} of ${task.stepCount} steps sent`}
              sx={{ mt: 1 }}
            />
          )}
        </CardContent>
      </CardActionArea>
    </Card>
  );
}
