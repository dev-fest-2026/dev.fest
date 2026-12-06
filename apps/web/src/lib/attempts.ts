'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Attempt } from '@guidelens/shared';
import { api } from './api';

export const attemptKeys = {
  all: ['attempts'] as const,
  mine: (taskId?: string) => ['attempts', 'mine', taskId ?? 'all'] as const,
};

/** The signed-in intern's attempts, newest first. */
export function useMyAttempts(taskId?: string) {
  return useQuery({
    queryKey: attemptKeys.mine(taskId),
    queryFn: () => api<Attempt[]>(`/attempts${taskId ? `?taskId=${taskId}` : ''}`),
  });
}

/** Starts a task, or resumes the attempt in progress. */
export function useStartAttempt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) => api<Attempt>('/attempts', { method: 'POST', json: { taskId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: attemptKeys.all }),
  });
}

export function useSubmitStep(attemptId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ stepId, mediaId }: { stepId: string; mediaId: string }) =>
      api<Attempt>(`/attempts/${attemptId}/steps/${stepId}/submission`, { method: 'POST', json: { mediaId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: attemptKeys.all }),
  });
}

/** The attempt in progress for a task, if any. */
export const inProgress = (attempts: Attempt[] | undefined, taskId: string) =>
  attempts?.find((a) => a.taskId === taskId && a.status === 'in_progress');

/** Steps with proof sent (waiting for review or approved). */
export const sentCount = (attempt: Attempt | undefined) =>
  attempt?.submissions.filter((s) => s.status !== 'rejected').length ?? 0;
