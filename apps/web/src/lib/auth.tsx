'use client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginInput, PublicUser } from '@guidelens/shared';
import { api, ApiError } from './api';

interface AuthState {
  /** undefined while loading; null when signed out. */
  user: PublicUser | null | undefined;
  login: (input: LoginInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const ME_KEY = ['auth', 'me'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api<PublicUser>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 5 * 60_000,
  });

  const loginMutation = useMutation({
    mutationFn: (input: LoginInput) => api<PublicUser>('/auth/login', { method: 'POST', json: input }),
    onSuccess: (user) => queryClient.setQueryData(ME_KEY, user),
  });

  const logoutMutation = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
    },
  });

  const value = useMemo<AuthState>(
    () => ({
      user: me.isPending ? undefined : (me.data ?? null),
      login: loginMutation.mutateAsync,
      logout: () => logoutMutation.mutateAsync(),
    }),
    [me.isPending, me.data, loginMutation.mutateAsync, logoutMutation],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export const isStaffRole = (role: PublicUser['role']) => role === 'admin' || role === 'instructor';

/** Where a user lands after signing in. */
export const homeFor = (user: PublicUser) => (isStaffRole(user.role) ? '/admin/tasks' : '/');
