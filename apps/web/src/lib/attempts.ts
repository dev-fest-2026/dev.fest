'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AiUsage,
  Attempt,
  ObservationResult,
  ObserveStepInput,
  VerificationResult,
  VerifyStepInput,
} from '@guidelens/shared';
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

/** Steps approved by verification. */
export const approvedCount = (attempt: Attempt | undefined) =>
  attempt?.submissions.filter((s) => s.status === 'approved').length ?? 0;

/** Formal check of the current step's latest photo. Only APPROVED advances the attempt. */
export function useVerifyStep(attemptId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: VerifyStepInput) =>
      api<VerificationResult>(`/attempts/${attemptId}/verify`, { method: 'POST', json: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: attemptKeys.all }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['ai', 'usage'] }),
  });
}

/** The latest finished attempt for a task, if any (shown when nothing is in progress). */
export const latestCompleted = (attempts: Attempt[] | undefined, taskId: string) =>
  attempts?.find((a) => a.taskId === taskId && a.status === 'completed');

/** Gemini requests used by the API process, against the test budget (GEMINI_CALL_BUDGET). */
export function useAiUsage() {
  return useQuery({ queryKey: ['ai', 'usage'], queryFn: () => api<AiUsage>('/ai/usage') });
}

/** Advisory look at one live frame of the current step. Never approves or advances. */
export function useObserveStep(attemptId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ObserveStepInput) =>
      api<ObservationResult>(`/attempts/${attemptId}/observe`, { method: 'POST', json: input }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['ai', 'usage'] }),
  });
}
