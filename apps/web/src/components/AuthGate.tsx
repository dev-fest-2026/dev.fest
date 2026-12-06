'use client';
import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { UserRole } from '@guidelens/shared';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import { homeFor, useAuth } from '@/lib/auth';

interface AuthGateProps {
  /** Who may see the page; any signed-in user when omitted. */
  roles?: readonly UserRole[];
  /** Shown to a signed-in user without one of `roles`. */
  notAllowed?: string;
  children: ReactNode;
}

/**
 * Signed-out users go to /login; users without one of `roles` see "Not allowed".
 * Each page wraps itself in this, so layouts always render their children
 * (Next.js validates every segment for instant navigation).
 */
export function AuthGate({ roles, notAllowed = 'This page is not for your role.', children }: AuthGateProps) {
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

  if (roles && !roles.includes(user.role)) {
    return (
      <Box sx={{ py: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Not allowed
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {notAllowed}
        </Typography>
        <Button component={Link} href={homeFor(user)} variant="contained">
          Go to home
        </Button>
      </Box>
    );
  }

  return children;
}
