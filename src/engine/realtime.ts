import type { SseInvalidateMessage } from '../domain/realtime';
import type { Tag } from './define';
import { createSignal, type Signal } from './signal';
import type { TimelineRecorder } from './timeline';

export interface RealtimeChannelHandle {
  readonly isConnected: Signal<boolean>;
  disconnect(): void;
}

export interface SseChannelOptions {
  readonly url?: string;
  readonly coalesceMs?: number;
}

export interface WebSocketChannelOptions<TMessage = unknown> {
  readonly url?: string;
  readonly onMessage: (message: TMessage) => void;
}

export const DEFAULT_SSE_URL = '/api/events';
export const DEFAULT_SSE_COALESCE_MS = 60;
export const DEFAULT_WS_URL = '/ws/updates';

function resolveWsUrl(url: string): string {
  if (url.startsWith('ws://') || url.startsWith('wss://')) {
    return url;
  }
  const loc = globalThis.location;
  const protocol = loc?.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = loc?.host || 'localhost';
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${protocol}//${host}${path}`;
}

function isSseInvalidateMessage(value: unknown): value is SseInvalidateMessage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.type === 'invalidate' &&
    Array.isArray(candidate.tags) &&
    candidate.tags.every((tag) => typeof tag === 'string')
  );
}

export function createSseChannel(
  options: SseChannelOptions,
  deps: {
    readonly timeline: TimelineRecorder;
    readonly invalidate: (tags: readonly Tag[], options: { coalesceMs: number; source: string }) => Promise<void>;
  },
): RealtimeChannelHandle {
  const url = options.url ?? DEFAULT_SSE_URL;
  const coalesceMs = options.coalesceMs ?? DEFAULT_SSE_COALESCE_MS;
  const isConnected = createSignal(false);
  const eventSource = new EventSource(url);
  let disposed = false;

  const handleOpen = () => {
    if (disposed) {
      return;
    }
    isConnected.set(true);
    deps.timeline.record('sse:connect', 'sse', url);
  };

  const handleMessage = (event: MessageEvent) => {
    if (disposed) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    } catch {
      return;
    }
    if (!isSseInvalidateMessage(parsed) || parsed.tags.length === 0) {
      return;
    }
    const tags = parsed.tags as readonly Tag[];
    deps.timeline.record('sse:invalidate', 'sse', tags.join(','), tags.join(', '));
    void deps.invalidate(tags, { coalesceMs, source: 'sse' });
  };

  const handleError = () => {
    if (disposed) {
      return;
    }
    isConnected.set(false);
  };

  eventSource.addEventListener('open', handleOpen);
  eventSource.addEventListener('message', handleMessage);
  eventSource.addEventListener('error', handleError);

  return {
    isConnected,
    disconnect() {
      if (disposed) {
        return;
      }
      disposed = true;
      eventSource.removeEventListener('open', handleOpen);
      eventSource.removeEventListener('message', handleMessage);
      eventSource.removeEventListener('error', handleError);
      eventSource.close();
      isConnected.set(false);
      deps.timeline.record('sse:disconnect', 'sse', url);
    },
  };
}

export function createWebSocketChannel<TMessage>(
  options: WebSocketChannelOptions<TMessage>,
  deps: {
    readonly timeline: TimelineRecorder;
  },
): RealtimeChannelHandle {
  const url = options.url ?? DEFAULT_WS_URL;
  const resolvedUrl = resolveWsUrl(url);
  const isConnected = createSignal(false);
  const socket = new WebSocket(resolvedUrl);
  let disposed = false;

  const handleOpen = () => {
    if (disposed) {
      return;
    }
    isConnected.set(true);
    deps.timeline.record('ws:connect', 'ws', url);
  };

  const handleMessage = (event: MessageEvent) => {
    if (disposed) {
      return;
    }
    let parsed: unknown = event.data;
    if (typeof event.data === 'string') {
      try {
        parsed = JSON.parse(event.data);
      } catch {
        parsed = event.data;
      }
    }
    const detail =
      typeof parsed === 'object' && parsed !== null && 'type' in parsed
        ? String((parsed as { type: unknown }).type)
        : 'message';
    deps.timeline.record('ws:message', 'ws', url, detail);
    options.onMessage(parsed as TMessage);
  };

  const handleClose = () => {
    if (disposed) {
      return;
    }
    isConnected.set(false);
  };

  const handleError = () => {
    if (disposed) {
      return;
    }
    isConnected.set(false);
  };

  socket.addEventListener('open', handleOpen);
  socket.addEventListener('message', handleMessage);
  socket.addEventListener('close', handleClose);
  socket.addEventListener('error', handleError);

  return {
    isConnected,
    disconnect() {
      if (disposed) {
        return;
      }
      disposed = true;
      socket.removeEventListener('open', handleOpen);
      socket.removeEventListener('message', handleMessage);
      socket.removeEventListener('close', handleClose);
      socket.removeEventListener('error', handleError);
      socket.close();
      isConnected.set(false);
      deps.timeline.record('ws:disconnect', 'ws', url);
    },
  };
}
