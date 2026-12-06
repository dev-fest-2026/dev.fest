'use client';
import { useState } from 'react';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { updateStepSchema, type TaskStep, type UpdateStepInput } from '@guidelens/shared';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MediaTile } from '@/components/media/MediaTile';
import { MediaUploader } from '@/components/media/MediaUploader';
import { useTaskActions } from '@/lib/tasks';
import { StepFields, toStepInput, type StepErrors, type StepValues } from './StepFields';

interface StepCardProps {
  taskId: string;
  step: TaskStep;
  /** All step ids in order, for moving this one. */
  order: string[];
  locked: boolean;
}

const valuesOf = (step: TaskStep): StepValues => ({
  title: step.title,
  instruction: step.instruction,
  expectedResult: step.expectedResult ?? '',
});

export function StepCard({ taskId, step, order, locked }: StepCardProps) {
  const actions = useTaskActions(taskId);
  const [values, setValues] = useState<StepValues>(() => valuesOf(step));
  const [errors, setErrors] = useState<StepErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const saved = valuesOf(step);
  const dirty = (Object.keys(saved) as Array<keyof StepValues>).some((k) => saved[k] !== values[k]);
  const index = order.indexOf(step.id);

  const error =
    actions.updateStep.error ?? actions.reorder.error ?? actions.removeStep.error ??
    actions.attachMedia.error ?? actions.detachMedia.error;

  function move(by: -1 | 1) {
    const next = [...order];
    const [id] = next.splice(index, 1);
    next.splice(index + by, 0, id!);
    actions.reorder.mutate(next);
  }

  async function save() {
    const { input, errors: found } = toStepInput(values, updateStepSchema);
    setErrors(found);
    if (!input) return;
    await actions.updateStep.mutateAsync({ stepId: step.id, input: input as UpdateStepInput }).catch(() => undefined);
  }

  const headingId = `step-${step.id}-title`;

  return (
    <Paper variant="outlined" component="section" aria-labelledby={headingId} sx={{ p: 3 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
        <Chip size="small" color="primary" label={`Step ${step.position}`} />
        <Typography id={headingId} variant="subtitle1" component="h3" sx={{ flexGrow: 1, minWidth: 0 }} noWrap>
          {step.title}
        </Typography>
        {!locked && (
          <>
            <Tooltip title="Move up">
              <span>
                <IconButton aria-label={`Move step ${step.position} up`} disabled={index === 0 || actions.reorder.isPending} onClick={() => move(-1)}>
                  <ArrowUpward />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Move down">
              <span>
                <IconButton
                  aria-label={`Move step ${step.position} down`}
                  disabled={index === order.length - 1 || actions.reorder.isPending}
                  onClick={() => move(1)}
                >
                  <ArrowDownward />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Delete step">
              <IconButton aria-label={`Delete step ${step.position}`} onClick={() => setConfirmDelete(true)}>
                <DeleteOutlined />
              </IconButton>
            </Tooltip>
          </>
        )}
      </Stack>

      <Stack spacing={2}>
        {error && <Alert severity="error">{error.message}</Alert>}
        <StepFields values={values} errors={errors} onChange={setValues} disabled={locked || actions.updateStep.isPending} />
        {!locked && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button disabled={!dirty || actions.updateStep.isPending} onClick={() => { setValues(saved); setErrors({}); }}>
              Discard
            </Button>
            <Button
              variant="contained"
              disabled={!dirty || actions.updateStep.isPending}
              onClick={() => void save()}
              startIcon={actions.updateStep.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              Save step
            </Button>
          </Stack>
        )}

        <Typography variant="subtitle2" component="h4">
          Reference photos and videos
        </Typography>
        {step.media.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {locked ? 'No reference media.' : 'None yet. Show the intern what this step looks like when done.'}
          </Typography>
        )}
        {step.media.length > 0 && (
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: (theme) => `repeat(auto-fill, minmax(${theme.spacing(28)}, 1fr))`,
            }}
          >
            {step.media.map((asset) => (
              <MediaTile
                key={asset.id}
                asset={asset}
                removing={removingId === asset.id}
                onRemove={
                  locked
                    ? undefined
                    : () => {
                        setRemovingId(asset.id);
                        actions.detachMedia.mutate(
                          { stepId: step.id, mediaId: asset.id },
                          { onSettled: () => setRemovingId(null) },
                        );
                      }
                }
              />
            ))}
          </Box>
        )}
        {!locked && (
          <MediaUploader
            label={`Reference photo or video for step ${step.position}`}
            onUploaded={(asset) => actions.attachMedia.mutateAsync({ stepId: step.id, mediaId: asset.id })}
          />
        )}
      </Stack>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete step ${step.position}?`}
        confirmLabel="Delete step"
        pending={actions.removeStep.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          actions.removeStep.mutate(step.id, { onSettled: () => setConfirmDelete(false) })
        }
      >
        “{step.title}” and its reference media links will be removed. The steps after it move up.
      </ConfirmDialog>
    </Paper>
  );
}
