import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import ErrorOutlined from '@mui/icons-material/ErrorOutlined';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import type { MediaCheckId, MediaCheckResult } from '@guidelens/shared';

export const CHECK_LABELS: Record<MediaCheckId, string> = {
  'file-type': 'File type',
  'max-size': 'File size',
  readable: 'File opens',
  'min-resolution': 'Picture size',
  'max-duration': 'Video length',
  'max-pages': 'Page count',
};

/** The automatic upload checks, passed or failed, with what was measured. */
export function CheckList({ checks }: { checks: MediaCheckResult[] }) {
  return (
    <List dense disablePadding>
      {checks.map((check) => (
        <ListItem key={check.id} disableGutters>
          <ListItemIcon sx={{ minWidth: (theme) => theme.spacing(4) }}>
            {check.passed ? (
              <CheckCircleOutlined fontSize="small" color="success" titleAccess="Passed" />
            ) : (
              <ErrorOutlined fontSize="small" color="error" titleAccess="Failed" />
            )}
          </ListItemIcon>
          <ListItemText primary={CHECK_LABELS[check.id]} secondary={check.message} />
        </ListItem>
      ))}
    </List>
  );
}
