import type { SseTaskChangedEvent, Task, WsTaskPushEvent } from '@gyro/mocks';
import { defineChannel } from 'ng-gyro';
import { taskTags } from './task-tags';
import * as tasks from './tasks.api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTask(value: unknown): value is Task {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['title'] === 'string' &&
    (value['status'] === 'open' || value['status'] === 'done') &&
    typeof value['updatedAt'] === 'string' &&
    typeof value['version'] === 'number'
  );
}

function parseSseEvent(raw: unknown): SseTaskChangedEvent | null {
  if (typeof raw !== 'string') return null;
  const parsed: unknown = JSON.parse(raw);
  if (isRecord(parsed) && typeof parsed['taskId'] === 'string') {
    return { taskId: parsed['taskId'] };
  }
  return null;
}

function parseWsEvent(raw: unknown): WsTaskPushEvent | null {
  if (typeof raw !== 'string') return null;
  const parsed: unknown = JSON.parse(raw);
  if (isRecord(parsed) && parsed['type'] === 'task:updated' && isTask(parsed['task'])) {
    return { type: 'task:updated', task: parsed['task'] };
  }
  return null;
}

function buildWebSocketUrl(path: string): URL {
  const url = new URL(path, globalThis.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url;
}

/**
 * Real `EventSource` SSE channel on `GET /api/events`.
 * Maps server `task:changed` events to tag invalidation and signals `reconnect()` on subsequent
 * `open` events after a stream drop so active queries catch up automatically.
 */
export const tasksSseChannel = defineChannel<SseTaskChangedEvent>({
  connect({ emit, reconnect }) {
    const source = new EventSource('/api/events');
    let hasOpened = false;

    const onOpen = () => {
      if (hasOpened) {
        reconnect();
      } else {
        hasOpened = true;
      }
    };

    const onTaskChanged = (message: Event) => {
      if (!(message instanceof MessageEvent)) return;
      try {
        const event = parseSseEvent(message.data);
        if (event) {
          emit(event);
        } else {
          console.error('[tasksSseChannel] Ignoring unexpected SSE payload', message.data);
        }
      } catch (error) {
        console.error('[tasksSseChannel] Failed to parse SSE payload', error);
      }
    };

    source.addEventListener('open', onOpen);
    source.addEventListener('task:changed', onTaskChanged);

    return () => {
      source.removeEventListener('open', onOpen);
      source.removeEventListener('task:changed', onTaskChanged);
      source.close();
    };
  },
  onEvent(event, ctx) {
    ctx.invalidate(taskTags.all(), taskTags.byId(event.taskId));
  },
});

/**
 * Real `WebSocket` channel on `/ws/updates`.
 * Writes pushed task payloads directly into both the detail and list caches via `setQueryData`
 * so mounted views update immediately with zero extra GET requests.
 */
export const tasksWsChannel = defineChannel<WsTaskPushEvent>({
  connect({ emit }) {
    const socket = new WebSocket(buildWebSocketUrl('/ws/updates'));

    const onMessage = (message: MessageEvent) => {
      try {
        const event = parseWsEvent(message.data);
        if (event) {
          emit(event);
        } else {
          console.error('[tasksWsChannel] Ignoring unexpected WebSocket payload', message.data);
        }
      } catch (error) {
        console.error('[tasksWsChannel] Failed to parse WebSocket payload', error);
      }
    };

    socket.addEventListener('message', onMessage);

    return () => {
      socket.removeEventListener('message', onMessage);
      socket.close();
    };
  },
  onEvent({ task }, ctx) {
    ctx.setQueryData(tasks.byId, task.id, task);
    ctx.setQueryData(tasks.list, (prev) => {
      if (!prev) return undefined;
      const exists = prev.some((item) => item.id === task.id);
      return exists ? prev.map((item) => (item.id === task.id ? task : item)) : [...prev, task];
    });
  },
});
