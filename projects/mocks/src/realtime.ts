import { http, HttpResponse, sse, ws, type AnyHandler } from 'msw';
import type { Task, TaskPatch } from './index';

/** Payload pushed over `GET /api/events` whenever a task changes on the mock server. */
export interface SseTaskChangedEvent {
  readonly taskId: string;
}

/** Payload pushed over `/ws/updates` carrying the updated task for direct cache writes. */
export interface WsTaskPushEvent {
  readonly type: 'task:updated';
  readonly task: Task;
}

/** Minimal store callbacks needed by the realtime simulation handlers. */
export interface TaskStoreAccess {
  readonly findById: (id: string) => Task | undefined;
  readonly patch: (id: string, patch: TaskPatch) => Task | undefined;
}

interface SseClient {
  send(payload: { event: 'task:changed'; data: SseTaskChangedEvent } | { retry: number }): void;
  close(): void;
}

interface WsClient {
  send(data: string): void;
}

const DEFAULT_SIM_TASK_ID = '2';
const SSE_RETRY_MS = 100;
const SSE_BURST_COUNT = 10;

async function readSimTargetId(request: Request): Promise<string> {
  const body = await request.text();
  if (!body) return DEFAULT_SIM_TASK_ID;
  try {
    const parsed: unknown = JSON.parse(body);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      typeof parsed.id === 'string' &&
      parsed.id.length > 0
    ) {
      return parsed.id;
    }
  } catch (error) {
    console.error('[mocks] Failed to parse simulation request body', error);
  }
  return DEFAULT_SIM_TASK_ID;
}

function stripSimulationSuffix(title: string): string {
  return title.replace(/ \[[^\]]+\]$/, '');
}

function mutateForSimulation(
  store: TaskStoreAccess,
  id: string,
  label: string,
): Task | undefined {
  const current = store.findById(id);
  if (!current) return undefined;
  const nextStatus: Task['status'] = current.status === 'done' ? 'open' : 'done';
  const nextVersion = current.version + 1;
  return store.patch(id, {
    status: nextStatus,
    title: `${stripSimulationSuffix(current.title)} [${label} v${nextVersion}]`,
  });
}

/**
 * Builds MSW's browser-only realtime handlers (SSE, WebSocket, and simulation endpoints) backed by
 * the shared in-memory task store. Requires a global `EventSource` (browsers only; ADR-0002).
 */
export function buildRealtimeHandlers(store: TaskStoreAccess): readonly AnyHandler[] {
  const sseClients = new Set<SseClient>();
  const wsClients = new Set<WsClient>();

  const updatesWs = ws.link('/ws/updates');

  const broadcastSse = (taskId: string) => {
    for (const client of sseClients) {
      client.send({ event: 'task:changed', data: { taskId } });
    }
  };

  return [
    sse<{ 'task:changed': SseTaskChangedEvent }>('/api/events', ({ client, request }) => {
      sseClients.add(client);
      client.send({ retry: SSE_RETRY_MS });
      request.signal.addEventListener('abort', () => sseClients.delete(client), { once: true });
    }),
    updatesWs.addEventListener('connection', ({ client }) => {
      wsClients.add(client);
      client.addEventListener('close', () => wsClients.delete(client), { once: true });
    }),
    http.post('/api/sim/sse-update', async ({ request }) => {
      const id = await readSimTargetId(request);
      const updated = mutateForSimulation(store, id, 'SSE');
      if (!updated) return new HttpResponse(null, { status: 404 });

      broadcastSse(updated.id);
      return HttpResponse.json(updated);
    }),
    http.post('/api/sim/sse-burst', async ({ request }) => {
      const id = await readSimTargetId(request);
      const updated = mutateForSimulation(store, id, 'Burst');
      if (!updated) return new HttpResponse(null, { status: 404 });

      for (let i = 0; i < SSE_BURST_COUNT; i++) {
        broadcastSse(updated.id);
      }
      return HttpResponse.json(updated);
    }),
    http.post('/api/sim/sse-drop', async ({ request }) => {
      const id = await readSimTargetId(request);
      const updated = mutateForSimulation(store, id, 'Recovered');
      if (!updated) return new HttpResponse(null, { status: 404 });

      const activeClients = [...sseClients];
      sseClients.clear();
      for (const client of activeClients) {
        client.close();
      }
      return HttpResponse.json(updated);
    }),
    http.post('/api/sim/ws-push', async ({ request }) => {
      const id = await readSimTargetId(request);
      const updated = mutateForSimulation(store, id, 'WS');
      if (!updated) return new HttpResponse(null, { status: 404 });

      const payload: WsTaskPushEvent = { type: 'task:updated', task: updated };
      const encoded = JSON.stringify(payload);
      for (const client of wsClients) {
        client.send(encoded);
      }
      return HttpResponse.json(updated);
    }),
  ];
}
