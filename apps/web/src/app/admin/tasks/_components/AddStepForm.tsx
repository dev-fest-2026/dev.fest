'use client';
import { useState, type FormEvent } from 'react';
import AddIcon from '@mui/icons-material/Add';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { createStepSchema, type CreateStepInput } from '@guidelens/shared';
import { useTaskActions } from '@/lib/tasks';
import { StepFields, toStepInput, type StepErrors, type StepValues } from './StepFields';

const EMPTY: StepValues = { title: '', instruction: '', expectedResult: '' };

export function AddStepForm({ taskId, nextNumber }: { taskId: string; nextNumber: number }) {
  const { addStep } = useTaskActions(taskId);
  const [values, setValues] = useState<StepValues>(EMPTY);
  const [errors, setErrors] = useState<StepErrors>({});

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { input, errors: found } = toStepInput(values, createStepSchema);
    setErrors(found);
    if (!input) return;
    const ok = await addStep.mutateAsync(input as CreateStepInput).then(
      () => true,
      () => false,
    );
    if (ok) setValues(EMPTY);
  }

  return (
    <Paper variant="outlined" component="form" noValidate onSubmit={onSubmit} sx={{ p: 3 }}>
      <Typography variant="subtitle1" component="h3" sx={{ mb: 2 }}>
        Add step {nextNumber}
      </Typography>
      <Stack spacing={2}>
        {addStep.error && <Alert severity="error">{addStep.error.message}</Alert>}
        <StepFields values={values} errors={errors} onChange={setValues} disabled={addStep.isPending} />
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Button
            type="submit"
            variant="contained"
            startIcon={addStep.isPending ? <CircularProgress size={16} color="inherit" /> : <AddIcon />}
            disabled={addStep.isPending}
          >
            Add step
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}
