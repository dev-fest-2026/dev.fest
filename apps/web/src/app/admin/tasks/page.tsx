'use client';
import { useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import AddIcon from '@mui/icons-material/Add';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { PageHeader } from '@/components/PageHeader';
import { StatusChip } from '@/components/StatusChip';
import { STAFF_ROLES, type TaskStatus } from '@guidelens/shared';
import { useTaskList } from '@/lib/tasks';
import { AuthGate } from '@/components/AuthGate';
import { NewTaskDialog } from './_components/NewTaskDialog';

const FILTERS: Array<{ value: TaskStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
];

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function TasksPage() {
  return (
    <AuthGate roles={STAFF_ROLES} notAllowed="The admin area is for instructors and admins.">
      <TaskList />
    </AuthGate>
  );
}

function TaskList() {
  const router = useRouter();
  const [filter, setFilter] = useState<TaskStatus | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const tasks = useTaskList(filter === 'all' ? undefined : filter);

  const newTaskButton = (
    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
      New task
    </Button>
  );

  return (
    <>
      <PageHeader title="Tasks" actions={newTaskButton} />

      <Tabs
        value={filter}
        onChange={(_e, value: TaskStatus | 'all') => setFilter(value)}
        aria-label="Filter tasks by status"
        sx={{ mb: 2 }}
        variant="scrollable"
        allowScrollButtonsMobile
      >
        {FILTERS.map((f) => (
          <Tab key={f.value} value={f.value} label={f.label} />
        ))}
      </Tabs>

      {tasks.isError ? (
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
      ) : tasks.data?.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {filter === 'all' ? 'No tasks yet' : 'No tasks with this status'}
          </Typography>
          {filter === 'all' && newTaskButton}
        </Paper>
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table aria-label="Tasks">
            <TableHead>
              <TableRow>
                <TableCell>Title</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Steps</TableCell>
                <TableCell>Last updated</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {tasks.isPending
                ? Array.from({ length: 3 }, (_, i) => (
                    <TableRow key={i}>
                      {Array.from({ length: 4 }, (_c, j) => (
                        <TableCell key={j}>
                          <Skeleton />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : tasks.data.map((task) => {
                    const href = `/admin/tasks/${task.id}`;
                    return (
                      <TableRow
                        key={task.id}
                        hover
                        onClick={() => router.push(href)}
                        sx={{ cursor: 'pointer' }}
                      >
                        <TableCell>
                          {/* The link keeps the row reachable by keyboard and screen readers. */}
                          <Link
                            component={NextLink}
                            href={href}
                            underline="hover"
                            color="inherit"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {task.title}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <StatusChip status={task.status} />
                        </TableCell>
                        <TableCell align="right">{task.stepCount}</TableCell>
                        <TableCell>
                          {dateFormat.format(new Date(task.updatedAt))}
                        </TableCell>
                      </TableRow>
                    );
                  })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <NewTaskDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
