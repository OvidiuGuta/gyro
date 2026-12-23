/*
 * The demo's task queries, mutations, and actions. Import as a group, `import * as tasks from './tasks.api'`,
 * and pass a definition to `injectQuery`, `injectMutation`, or `injectAction`.
 */
import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import type { SlowSavesSetting, Task, TaskPatch } from '@gyro/mocks';
import { defineAction, defineMutation, defineQuery } from 'ng-gyro';
import { taskTags } from './task-tags';
import { TaskSchema } from './task.schema';

/** Arguments to `tasks.update`: the target task id plus the fields to patch. */
export type UpdateTaskArgs = { readonly id: string } & TaskPatch;

/** Realtime simulation actions exposed by the demo's mock server (`/api/sim/*`). */
export type RealtimeSimulationKind = 'sse-update' | 'sse-burst' | 'sse-drop' | 'ws-push';

/** Arguments to `tasks.simulateRealtime`: the simulation endpoint and optional target task id. */
export interface SimulateRealtimeArgs {
  readonly kind: RealtimeSimulationKind;
  readonly id?: string;
}

/** Every task, from `GET /api/tasks`. */
export const list = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    tags: [taskTags.all()],
    handler: () => http.get<Task[]>('/api/tasks'),
  };
});

/** One task by id, from `GET /api/tasks/:id`, validated against `TaskSchema`. */
export const byId = defineQuery(() => {
  const http = inject(HttpClient);
  return {
    handler: (id: string) => http.get(`/api/tasks/${encodeURIComponent(id)}`),
    tags: (id) => [taskTags.byId(id)],
    schema: TaskSchema,
  };
});

/**
 * Updates a task's title and/or status via `PATCH /api/tasks/:id`, invalidating list and detail.
 * The edit shows on every view at once, and is undone if the save fails.
 */
export const update = defineMutation(() => {
  const http = inject(HttpClient);
  return {
    handler: ({ id, ...patch }: UpdateTaskArgs) =>
      http.patch(`/api/tasks/${encodeURIComponent(id)}`, patch),
    optimistic: ({ id, ...patch }, ctx) => {
      ctx.update(taskTags.byId(id), (task) => ({ ...task, ...patch }));
      ctx.update(taskTags.all(), (tasks) =>
        tasks.map((task) => (task.id === id ? { ...task, ...patch } : task)),
      );
    },
    invalidates: ({ id }) => [taskTags.all(), taskTags.byId(id)],
    schema: TaskSchema,
  };
});

/** Triggers one mock server realtime simulation (`POST /api/sim/*`) without touching the cache. */
export const simulateRealtime = defineAction(() => {
  const http = inject(HttpClient);
  return {
    handler: ({ kind, id }: SimulateRealtimeArgs) =>
      http.post<Task>(`/api/sim/${kind}`, id ? { id } : {}),
  };
});

/** Turns the mock server's slow saves on or off (`POST /api/sim/slow-saves`), resolving the setting now in force. */
export const setSlowSaves = defineAction(() => {
  const http = inject(HttpClient);
  return {
    handler: (setting: SlowSavesSetting) =>
      http.post<SlowSavesSetting>('/api/sim/slow-saves', setting),
  };
});

/** Makes the mock server answer the next save with a 500 (`POST /api/sim/fail-next-save`). */
export const failNextSave = defineAction(() => {
  const http = inject(HttpClient);
  return {
    handler: () => http.post<null>('/api/sim/fail-next-save', null),
  };
});
