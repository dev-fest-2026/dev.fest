import Chip, { type ChipProps } from '@mui/material/Chip';
import type { MediaStatus, SubmissionStatus, TaskStatus } from '@guidelens/shared';

type Status = TaskStatus | MediaStatus | SubmissionStatus;

const LOOK: Record<Status, { label: string; color: ChipProps['color']; variant: ChipProps['variant'] }> = {
  draft: { label: 'Draft', color: 'default', variant: 'filled' },
  published: { label: 'Published', color: 'success', variant: 'filled' },
  archived: { label: 'Archived', color: 'default', variant: 'outlined' },
  ready: { label: 'Passed checks', color: 'success', variant: 'outlined' },
  rejected: { label: 'Rejected', color: 'error', variant: 'filled' },
  pending: { label: 'Pending', color: 'default', variant: 'outlined' },
  approved: { label: 'Approved', color: 'success', variant: 'filled' },
};

/** One look per status, everywhere a status is shown. */
export function StatusChip({ status }: { status: Status }) {
  const look = LOOK[status];
  return <Chip size="small" label={look.label} color={look.color} variant={look.variant} />;
}
