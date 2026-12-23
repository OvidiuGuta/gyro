import type { SseTaskChangedEvent, Task, WsTaskPushEvent } from '@gyro/mocks';
import { defineChannel } from 'ng-gyro';
import { placeTask } from './place-task';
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

function dispatchParsedPayload<TEvent>(
  data: unknown,
  parse: (raw: unknown) => TEvent | null,
  emit: (event: TEvent) => void,
  channelName: string,
  payloadKind: string,
): void {
  try {
    const event = parse(data);
    if (event) {
      emit(event);
    } else {
      console.error(`[${channelName}] Ignoring unexpected ${payloadKind} payload`, data);
    }
  } catch (error) {
    console.error(`[${channelName}] Failed to parse ${payloadKind} payload`, error);
  }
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
      dispatchParsedPayload(message.data, parseSseEvent, emit, 'tasksSseChannel', 'SSE');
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
 * Puts each pushed task into the cached detail and every cached list it belongs to, takes it out of
 * the others, and replaces it where the feed and the table hold it, via `ctx.update`, so all of them
 * change at once with zero extra GET requests. A view that is not cached yet fetches the task itself.
 */
export const tasksWsChannel = defineChannel<WsTaskPushEvent>({
  connect({ emit }) {
    const socket = new WebSocket(buildWebSocketUrl('/ws/updates'));

    const onMessage = (message: MessageEvent) => {
      dispatchParsedPayload(message.data, parseWsEvent, emit, 'tasksWsChannel', 'WebSocket');
    };

    socket.addEventListener('message', onMessage);

    return () => {
      socket.removeEventListener('message', onMessage);
      socket.close();
    };
  },
  onEvent({ task }, ctx) {
    ctx.update(taskTags.byId(task.id), () => task);
    ctx.update(tasks.list, (list, status) => placeTask(list, task, status));
    tasks.changeInPlace(ctx, task.id, () => task);
  },
});
