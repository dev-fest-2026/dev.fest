'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { isStaffRole, useAuth } from '@/lib/auth';

/** Intern app shell: phone-width content. Always renders its children; each page guards itself with AuthGate. */
export default function InternLayout({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <AppBar position="static">
        <Toolbar sx={{ gap: 2 }}>
          <Typography variant="h6" component={Link} href="/" sx={{ color: 'inherit', textDecoration: 'none', flexGrow: 1 }}>
            GuideLens
          </Typography>
          <AccountMenu />
        </Toolbar>
      </AppBar>
      <Container component="main" maxWidth="sm" sx={{ py: 3, flexGrow: 1 }}>
        {children}
      </Container>
    </Box>
  );
}

function AccountMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;
  return (
    <>
      {isStaffRole(user.role) && (
        <Button component={Link} href="/admin/tasks" color="inherit">
          Admin
        </Button>
      )}
      <Typography variant="body2" sx={{ display: { xs: 'none', sm: 'block' } }}>
        {user.fullName}
      </Typography>
      <Button
        color="inherit"
        variant="outlined"
        size="small"
        onClick={() => void logout().then(() => router.replace('/login'))}
      >
        Log out
      </Button>
    </>
  );
}
