'use client';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import type { WorkflowIssue } from '@guidelens/shared';

/** What blocks publishing, and what the author should double-check (same rules as the API's publish check). */
export function IssueList({ issues }: { issues: WorkflowIssue[] }) {
  const blocking = issues.filter((i) => i.severity === 'blocking');
  const warnings = issues.filter((i) => i.severity === 'warning');
  if (issues.length === 0) return null;

  const list = (items: WorkflowIssue[]) => (
    <Box component="ul" sx={{ m: 0, pl: 2 }}>
      {items.map((i, n) => (
        <li key={n}>{i.message}</li>
      ))}
    </Box>
  );

  return (
    <Stack spacing={1} component="section" aria-label="Workflow checks">
      {blocking.length > 0 && (
        <Alert severity="error">
          <AlertTitle>Fix before publishing ({blocking.length})</AlertTitle>
          {list(blocking)}
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert severity="warning">
          <AlertTitle>Worth checking ({warnings.length})</AlertTitle>
          {list(warnings)}
        </Alert>
      )}
    </Stack>
  );
}
