'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { createTaskSchema } from '@guidelens/shared';
import { useCreateTask } from '@/lib/tasks';

/** Title + description → creates a draft and opens it in the editor. */
export function NewTaskDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const create = useCreateTask();
  const [titleError, setTitleError] = useState<string>();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = createTaskSchema.safeParse({
      title: data.get('title'),
      description: data.get('description'),
    });
    if (!parsed.success) {
      setTitleError(parsed.error.issues.find((i) => i.path[0] === 'title')?.message);
      return;
    }
    setTitleError(undefined);
    const task = await create.mutateAsync(parsed.data).catch(() => null);
    if (task) router.push(`/admin/tasks/${task.id}`);
  }

  const close = () => {
    if (create.isPending) return;
    create.reset();
    setTitleError(undefined);
    onClose();
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby="new-task-title">
      <form noValidate onSubmit={onSubmit}>
        <DialogTitle id="new-task-title">New task</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {create.error && <Alert severity="error">{create.error.message}</Alert>}
            <TextField
              name="title"
              label="Title"
              placeholder="e.g. Remove and refit a car wheel"
              required
              fullWidth
              autoFocus
              error={!!titleError}
              helperText={titleError}
            />
            <TextField
              name="description"
              label="Description"
              helperText="What the intern will learn, and any safety notes"
              fullWidth
              multiline
              minRows={3}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={create.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={create.isPending}
            startIcon={create.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Create task
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
