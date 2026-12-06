import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

interface PageHeaderProps {
  title: ReactNode;
  /** Shown beside the title, e.g. a status chip. */
  meta?: ReactNode;
  /** Small line above the title, e.g. a back link. */
  before?: ReactNode;
  /** Buttons on the right; they wrap below the title on small screens. */
  actions?: ReactNode;
}

/** The page's title row: the one h1 of the page, plus its actions. */
export function PageHeader({ title, meta, before, actions }: PageHeaderProps) {
  return (
    <Box component="header" sx={{ mb: 3 }}>
      {before && <Box sx={{ mb: 1 }}>{before}</Box>}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ alignItems: { xs: 'flex-start', sm: 'center' }, justifyContent: 'space-between' }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere' }}>
            {title}
          </Typography>
          {meta}
        </Stack>
        {actions && (
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            {actions}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
