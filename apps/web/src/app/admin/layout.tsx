'use client';
import { Suspense, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { isStaffRole, useAuth } from '@/lib/auth';

const NAV = [{ href: '/admin/tasks', label: 'Tasks' }];

/** Admin shell. Always renders its children; each page guards itself with StaffGate. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <AppBar position="static">
        <Toolbar sx={{ gap: 2 }}>
          <Typography variant="h6" component="div" sx={{ whiteSpace: 'nowrap' }}>
            GuideLens Admin
          </Typography>
          <Suspense fallback={<Box sx={{ flexGrow: 1 }} />}>
            <AdminNav />
          </Suspense>
          <AccountMenu />
        </Toolbar>
      </AppBar>
      <Container component="main" maxWidth="lg" sx={{ py: 3, flexGrow: 1 }}>
        {children}
      </Container>
    </Box>
  );
}

/** Reads the current path, so it streams in after prerendering. */
function AdminNav() {
  const pathname = usePathname();
  return (
    <Box component="nav" aria-label="Admin" sx={{ flexGrow: 1 }}>
      {NAV.map((item) => {
        const current = pathname.startsWith(item.href);
        return (
          <Button
            key={item.href}
            component={Link}
            href={item.href}
            color="inherit"
            aria-current={current ? 'page' : undefined}
            sx={{ fontWeight: current ? 'fontWeightBold' : undefined }}
          >
            {item.label}
          </Button>
        );
      })}
    </Box>
  );
}

/** Name, role and "Log out" once a staff user is known. */
function AccountMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user || !isStaffRole(user.role)) return null;
  return (
    <>
      <Stack sx={{ display: { xs: 'none', sm: 'flex' }, textAlign: 'right' }}>
        <Typography variant="body2">{user.fullName}</Typography>
        <Typography variant="caption" sx={{ textTransform: 'capitalize', opacity: 0.8 }}>
          {user.role}
        </Typography>
      </Stack>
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
