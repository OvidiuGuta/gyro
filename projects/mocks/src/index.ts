/*
 * Gyro's private fake API, shared by library tests, the demo and e2e tests.
 * Workspace-only: imported through the `@gyro/mocks` path alias, never by the library's source.
 */
import { http, HttpResponse } from 'msw';

/** A task on the spike's domain model. */
export interface Task {
  id: string;
  title: string;
  status: 'open' | 'done';
  updatedAt: string;
  version: number;
}

/** The hardcoded tasks `GET /api/tasks` serves. */
export const tasks: readonly Task[] = [
  {
    id: '1',
    title: 'Write the sync ADR',
    status: 'done',
    updatedAt: '2026-12-01T09:00:00.000Z',
    version: 2,
  },
  {
    id: '2',
    title: 'Set up the workspace',
    status: 'open',
    updatedAt: '2026-12-10T14:30:00.000Z',
    version: 1,
  },
  {
    id: '3',
    title: 'Build the core engine',
    status: 'open',
    updatedAt: '2026-12-15T08:15:00.000Z',
    version: 1,
  },
];

/** Every request handler of the fake API. */
export const handlers = [http.get('/api/tasks', () => HttpResponse.json(tasks.slice(1)))];
