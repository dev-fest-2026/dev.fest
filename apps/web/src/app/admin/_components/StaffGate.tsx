'use client';
import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import { isStaffRole, useAuth } from '@/lib/auth';

/**
 * Staff only: signed-out users go to /login; interns see "Not allowed".
 * Each admin page wraps itself in this, so the layout always renders its children
 * (Next.js validates every segment for instant navigation).
 */
export function StaffGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user === null) router.replace('/login');
  }, [user, router]);

  if (!user) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress aria-label="Loading" />
      </Box>
    );
  }

  if (!isStaffRole(user.role)) {
    return (
      <Box sx={{ py: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Not allowed
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          The admin area is for instructors and admins.
        </Typography>
        <Button component={Link} href="/" variant="contained">
          Go to home
        </Button>
      </Box>
    );
  }

  return children;
}
