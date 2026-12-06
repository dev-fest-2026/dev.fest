'use client';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';

export interface StepValues {
  title: string;
  instruction: string;
  expectedResult: string;
}
export type StepErrors = Partial<Record<keyof StepValues, string>>;

interface StepFieldsProps {
  values: StepValues;
  errors?: StepErrors;
  disabled?: boolean;
  onChange: (values: StepValues) => void;
}

/** The three fields of a step, shared by the add form and each step card. */
export function StepFields({ values, errors = {}, disabled, onChange }: StepFieldsProps) {
  const set = (key: keyof StepValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...values, [key]: e.target.value });
  return (
    <Stack spacing={2}>
      <TextField
        label="Step title"
        value={values.title}
        onChange={set('title')}
        required
        fullWidth
        disabled={disabled}
        error={!!errors.title}
        helperText={errors.title}
      />
      <TextField
        label="Instruction"
        value={values.instruction}
        onChange={set('instruction')}
        required
        fullWidth
        multiline
        minRows={2}
        disabled={disabled}
        error={!!errors.instruction}
        helperText={errors.instruction ?? 'What the intern does, in plain words'}
      />
      <TextField
        label="Expected result"
        value={values.expectedResult}
        onChange={set('expectedResult')}
        fullWidth
        multiline
        minRows={1}
        disabled={disabled}
        error={!!errors.expectedResult}
        helperText={errors.expectedResult ?? 'What "done" looks like — the reviewer checks this'}
      />
    </Stack>
  );
}

/** Validates with the shared schema; returns the input or the field errors. */
export function toStepInput(
  values: StepValues,
  schema: { safeParse: (v: unknown) => { success: true; data: unknown } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } },
) {
  const parsed = schema.safeParse({
    title: values.title,
    instruction: values.instruction,
    expectedResult: values.expectedResult.trim() ? values.expectedResult : null,
  });
  if (parsed.success) return { input: parsed.data, errors: {} as StepErrors };
  const errors: StepErrors = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] as keyof StepValues;
    errors[key] ??= issue.message;
  }
  return { input: null, errors };
}
