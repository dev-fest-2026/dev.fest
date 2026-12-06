'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { loginSchema } from '@guidelens/shared';
import { ApiError } from '@/lib/api';
import { homeFor, useAuth } from '@/lib/auth';

type FieldErrors = Partial<Record<'email' | 'password', string>>;

export default function LoginPage() {
  const router = useRouter();
  const { user, login } = useAuth();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Already signed in → go home.
  useEffect(() => {
    if (user) router.replace(homeFor(user));
  }, [user, router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = loginSchema.safeParse({ email: data.get('email'), password: data.get('password') });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'email') errors.email = 'Enter a valid email address';
        if (field === 'password') errors.password = 'Enter your password (at least 8 characters)';
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setError(null);
    setPending(true);
    try {
      const signedIn = await login(parsed.data);
      router.replace(homeFor(signedIn));
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'Wrong email or password'
          : err instanceof Error
            ? err.message
            : 'Sign-in failed',
      );
      setPending(false);
    }
  }

  return (
    <Box component="main" sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', py: 4 }}>
      <Container maxWidth="xs">
        <Paper variant="outlined" sx={{ p: { xs: 3, sm: 4 } }}>
          <Typography variant="h4" component="h1" gutterBottom>
            GuideLens
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            Sign in
          </Typography>

          <Stack component="form" noValidate onSubmit={onSubmit} spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              name="email"
              type="email"
              label="Email"
              autoComplete="username"
              required
              fullWidth
              autoFocus
              error={!!fieldErrors.email}
              helperText={fieldErrors.email}
            />
            <TextField
              name="password"
              type="password"
              label="Password"
              autoComplete="current-password"
              required
              fullWidth
              error={!!fieldErrors.password}
              helperText={fieldErrors.password}
            />
            <Button
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              disabled={pending}
              startIcon={pending ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              Sign in
            </Button>
          </Stack>
        </Paper>
      </Container>
    </Box>
  );
}
