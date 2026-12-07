'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateStepInput,
  CreateTaskInput,
  GenerateWorkflowInput,
  PublishTaskInput,
  TaskDetail,
  TaskStatus,
  TaskSummary,
  UpdateStepInput,
  UpdateTaskInput,
} from '@guidelens/shared';
import { api } from './api';

export const taskKeys = {
  all: ['tasks'] as const,
  list: (status?: TaskStatus) => ['tasks', 'list', status ?? 'all'] as const,
  detail: (id: string) => ['tasks', 'detail', id] as const,
};

export function useTaskList(status?: TaskStatus) {
  return useQuery({
    queryKey: taskKeys.list(status),
    queryFn: () => api<TaskSummary[]>(`/tasks${status ? `?status=${status}` : ''}`),
  });
}

export function useTask(id: string) {
  return useQuery({
    queryKey: taskKeys.detail(id),
    queryFn: () => api<TaskDetail>(`/tasks/${id}`),
    // A manual is being processed (maybe from another tab or before a reload): watch for the result.
    refetchInterval: (query) => (query.state.data?.ingestion?.status === 'processing' ? 5000 : false),
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) => api<TaskDetail>('/tasks', { method: 'POST', json: input }),
    onSuccess: (task) => {
      qc.setQueryData(taskKeys.detail(task.id), task);
      void qc.invalidateQueries({ queryKey: ['tasks', 'list'] });
    },
  });
}

/**
 * Every task mutation answers with the updated task: store it, refresh the lists.
 * One hook keeps the editor's many actions consistent.
 */
export function useTaskActions(id: string) {
  const qc = useQueryClient();
  const base = `/tasks/${id}`;
  const done = (task: TaskDetail) => {
    qc.setQueryData(taskKeys.detail(id), task);
    void qc.invalidateQueries({ queryKey: ['tasks', 'list'] });
  };
  // Called unconditionally, in the same order, on every render: a valid hook.
  const useAction = <A,>(fn: (arg: A) => Promise<TaskDetail>) =>
    useMutation({ mutationFn: fn, onSuccess: done });

  return {
    update: useAction((input: UpdateTaskInput) => api<TaskDetail>(base, { method: 'PATCH', json: input })),
    publish: useAction(() =>
      api<TaskDetail>(`${base}/publish`, { method: 'POST', json: { reviewConfirmed: true } satisfies PublishTaskInput }),
    ),
    toDraft: useAction(() => api<TaskDetail>(`${base}/draft`, { method: 'POST' })),
    archive: useAction(() => api<TaskDetail>(`${base}/archive`, { method: 'POST' })),
    addStep: useAction((input: CreateStepInput) => api<TaskDetail>(`${base}/steps`, { method: 'POST', json: input })),
    updateStep: useAction(({ stepId, input }: { stepId: string; input: UpdateStepInput }) =>
      api<TaskDetail>(`${base}/steps/${stepId}`, { method: 'PATCH', json: input }),
    ),
    removeStep: useAction((stepId: string) => api<TaskDetail>(`${base}/steps/${stepId}`, { method: 'DELETE' })),
    reorder: useAction((stepIds: string[]) =>
      api<TaskDetail>(`${base}/steps/order`, { method: 'PUT', json: { stepIds } }),
    ),
    attachMedia: useAction(({ stepId, mediaId }: { stepId: string; mediaId: string }) =>
      api<TaskDetail>(`${base}/steps/${stepId}/media`, { method: 'POST', json: { mediaId } }),
    ),
    /** Manual → draft steps (Gemini). Waits for the result, up to a few minutes. */
    generate: useMutation({
      mutationFn: (input: GenerateWorkflowInput) =>
        api<TaskDetail>(`${base}/generate`, { method: 'POST', json: input }),
      onSuccess: done,
      // A failed generation is saved on the task (status, source manual): reload it.
      onError: () => void qc.invalidateQueries({ queryKey: taskKeys.detail(id) }),
    }),
    detachMedia: useAction(({ stepId, mediaId }: { stepId: string; mediaId: string }) =>
      api<TaskDetail>(`${base}/steps/${stepId}/media/${mediaId}`, { method: 'DELETE' }),
    ),
  };
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: (_void, id) => {
      qc.removeQueries({ queryKey: taskKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: ['tasks', 'list'] });
    },
  });
}
