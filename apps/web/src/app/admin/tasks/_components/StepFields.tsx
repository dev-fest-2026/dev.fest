'use client';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { CRITERION_TYPES, type CriterionType, type TaskStep } from '@guidelens/shared';

/** One editable verification criterion. `key` is only for React; `id` is the API's (c1, c2…). */
export interface CriterionRow {
  key: string;
  id?: string;
  type: CriterionType;
  condition: string;
  mandatory: boolean;
}

/** Lists are edited as text, one item per line. */
const LIST_FIELDS = ['requiredObjects', 'requiredTools', 'manualChecks', 'commonMistakes'] as const;
type ListField = (typeof LIST_FIELDS)[number];

export interface StepValues extends Record<ListField, string> {
  title: string;
  instruction: string;
  expectedResult: string;
  referencePage: string;
  verificationCriteria: CriterionRow[];
}
/** Keyed by field, or `verificationCriteria.<index>.condition` for one criterion. */
export type StepErrors = Partial<Record<string, string>>;

const LIST_LABELS: Record<ListField, { label: string; help: string }> = {
  requiredObjects: { label: 'Parts', help: 'Parts used in this step, one per line' },
  requiredTools: { label: 'Tools', help: 'One per line' },
  manualChecks: { label: 'Checks the intern confirms', help: 'What a photo can’t show, e.g. “the screw is tight”' },
  commonMistakes: { label: 'Common mistakes', help: 'One per line; used to warn the intern' },
};

const TYPE_LABELS: Record<CriterionType, string> = {
  object: 'Right part',
  quantity: 'How many',
  position: 'Where',
  orientation: 'Which way',
  sequence: 'Earlier step intact',
  outcome: 'Overall result',
};

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

export const EMPTY_STEP: StepValues = {
  title: '',
  instruction: '',
  expectedResult: '',
  requiredObjects: '',
  requiredTools: '',
  manualChecks: '',
  commonMistakes: '',
  referencePage: '',
  verificationCriteria: [],
};

export const valuesOf = (step: TaskStep): StepValues => ({
  title: step.title,
  instruction: step.instruction,
  expectedResult: step.expectedResult ?? '',
  requiredObjects: step.requiredObjects.join('\n'),
  requiredTools: step.requiredTools.join('\n'),
  manualChecks: step.manualChecks.join('\n'),
  commonMistakes: step.commonMistakes.join('\n'),
  referencePage: step.referencePage?.toString() ?? '',
  verificationCriteria: step.verificationCriteria.map((c) => ({ ...c, key: c.id })),
});

/** Same content, ignoring React keys. */
export function sameValues(a: StepValues, b: StepValues): boolean {
  const plain = (v: StepValues) =>
    JSON.stringify({
      ...v,
      verificationCriteria: v.verificationCriteria.map((c) => [c.id, c.type, c.condition, c.mandatory]),
    });
  return plain(a) === plain(b);
}

interface StepFieldsProps {
  values: StepValues;
  errors?: StepErrors;
  disabled?: boolean;
  onChange: (values: StepValues) => void;
  /** Opens the source manual at a page; shown next to the page field when given. */
  manualUrlAt?: (page: number) => string | null;
}

/** The fields of a step, shared by the add form and each step card. */
export function StepFields({ values, errors = {}, disabled, onChange, manualUrlAt }: StepFieldsProps) {
  const set = (key: keyof StepValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...values, [key]: e.target.value });
  const criteria = values.verificationCriteria;
  const setCriterion = (index: number, change: Partial<CriterionRow>) =>
    onChange({ ...values, verificationCriteria: criteria.map((c, i) => (i === index ? { ...c, ...change } : c)) });
  const page = Number.parseInt(values.referencePage, 10);
  const pageLink = manualUrlAt && page >= 1 ? manualUrlAt(page) : null;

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

      <Box component="fieldset" sx={{ border: 0, p: 0, m: 0 }}>
        <Typography component="legend" variant="subtitle2" sx={{ mb: 0.5 }}>
          What the photo must show
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Each check is one statement a single photo of the finished step can confirm. At least one must be required.
        </Typography>
        <Stack spacing={1.5}>
          {criteria.map((c, index) => (
            <Stack key={c.key} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
              <TextField
                select
                label="Kind"
                value={c.type}
                onChange={(e) => setCriterion(index, { type: e.target.value as CriterionType })}
                disabled={disabled}
                sx={{ minWidth: 180 }}
                size="small"
              >
                {CRITERION_TYPES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label={`Check ${index + 1}`}
                value={c.condition}
                onChange={(e) => setCriterion(index, { condition: e.target.value })}
                disabled={disabled}
                fullWidth
                size="small"
                error={!!errors[`verificationCriteria.${index}.condition`]}
                helperText={errors[`verificationCriteria.${index}.condition`]}
              />
              <FormControlLabel
                label="Required"
                control={
                  <Checkbox
                    checked={c.mandatory}
                    onChange={(e) => setCriterion(index, { mandatory: e.target.checked })}
                    disabled={disabled}
                  />
                }
              />
              <Tooltip title="Remove check">
                <span>
                  <IconButton
                    aria-label={`Remove check ${index + 1}`}
                    disabled={disabled}
                    onClick={() => onChange({ ...values, verificationCriteria: criteria.filter((_, i) => i !== index) })}
                  >
                    <DeleteOutlined />
                  </IconButton>
                </span>
              </Tooltip>
            </Stack>
          ))}
          {errors.verificationCriteria && <FormHelperText error>{errors.verificationCriteria}</FormHelperText>}
          <Box>
            <Button
              size="small"
              startIcon={<AddIcon />}
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...values,
                  verificationCriteria: [
                    ...criteria,
                    { key: newKey(), type: 'outcome', condition: '', mandatory: criteria.length === 0 },
                  ],
                })
              }
            >
              Add check
            </Button>
          </Box>
        </Stack>
      </Box>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        {LIST_FIELDS.map((field) => (
          <TextField
            key={field}
            label={LIST_LABELS[field].label}
            value={values[field]}
            onChange={set(field)}
            multiline
            minRows={2}
            disabled={disabled}
            error={!!errors[field]}
            helperText={errors[field] ?? LIST_LABELS[field].help}
          />
        ))}
      </Box>

      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
        <TextField
          label="Manual page"
          value={values.referencePage}
          onChange={set('referencePage')}
          disabled={disabled}
          size="small"
          slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          error={!!errors.referencePage}
          helperText={errors.referencePage ?? 'Page of the source manual'}
          sx={{ width: 180 }}
        />
        {pageLink && (
          <Button href={pageLink} target="_blank" rel="noopener" endIcon={<OpenInNew fontSize="small" />} sx={{ mt: 0.5 }}>
            Open page {page}
          </Button>
        )}
      </Stack>
    </Stack>
  );
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** Validates with the shared schema; returns the input or the field errors. */
export function toStepInput(
  values: StepValues,
  schema: { safeParse: (v: unknown) => { success: true; data: unknown } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } },
) {
  const errors: StepErrors = {};
  const pageText = values.referencePage.trim();
  const page = pageText ? Number(pageText) : null;
  if (page !== null && !(Number.isInteger(page) && page >= 1)) errors.referencePage = 'A page number, 1 or more';

  const parsed = schema.safeParse({
    title: values.title,
    instruction: values.instruction,
    expectedResult: values.expectedResult.trim() ? values.expectedResult : null,
    requiredObjects: lines(values.requiredObjects),
    requiredTools: lines(values.requiredTools),
    manualChecks: lines(values.manualChecks),
    commonMistakes: lines(values.commonMistakes),
    referencePage: page,
    verificationCriteria: values.verificationCriteria.map(({ id, type, condition, mandatory }) => ({
      ...(id ? { id } : {}),
      type,
      condition,
      mandatory,
    })),
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [field, index, sub] = issue.path;
      const key = field === 'verificationCriteria' && sub !== undefined ? `${field}.${String(index)}.${String(sub)}` : String(field);
      errors[key] ??= issue.message;
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { input: null, errors };
  return { input: parsed.data, errors };
}
