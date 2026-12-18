import { sse, ws, type RequestHandler, type WebSocketHandler } from 'msw';
import type { SseInvalidateMessage, WsTaskMessage } from '../domain/realtime';

interface SseClientHandle {
  send(payload: { data: unknown }): void;
  close(): void;
}

export interface RealtimeMockHub {
  readonly handlers: readonly [RequestHandler, WebSocketHandler];
  emitSseInvalidate(tags: readonly string[]): void;
  emitSseBurst(tags: readonly string[], count: number, intervalMs?: number): Promise<void>;
  emitWsMessage(message: WsTaskMessage | Record<string, unknown>): void;
  getSseClientCount(): number;
  getWsClientCount(): number;
  waitForSseClients(minCount?: number, timeoutMs?: number): Promise<void>;
  waitForWsClients(minCount?: number, timeoutMs?: number): Promise<void>;
  reset(): void;
}

function waitForCondition(predicate: () => boolean, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for realtime client connection'));
        return;
      }
      setTimeout(check, 5);
    };
    check();
  });
}

export function createRealtimeMockHub(): RealtimeMockHub {
  const sseClients = new Set<SseClientHandle>();
  const wsLink = ws.link(/\/ws\/updates$/);

  const sseHandler = sse('/api/events', ({ client, request }) => {
    sseClients.add(client);
    request.signal.addEventListener(
      'abort',
      () => {
        sseClients.delete(client);
      },
      { once: true },
    );
  });

  const wsHandler = wsLink.addEventListener('connection', () => {
    // Connections are tracked automatically by wsLink.clients
  });

  function emitSseInvalidate(tags: readonly string[]): void {
    const payload: SseInvalidateMessage = {
      type: 'invalidate',
      tags: [...tags],
    };
    for (const client of Array.from(sseClients)) {
      try {
        client.send({ data: payload });
      } catch {
        sseClients.delete(client);
      }
    }
  }

  async function emitSseBurst(
    tags: readonly string[],
    count: number,
    intervalMs = 0,
  ): Promise<void> {
    for (let i = 0; i < count; i += 1) {
      emitSseInvalidate(tags);
      if (intervalMs > 0 && i < count - 1) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    }
  }

  function emitWsMessage(message: WsTaskMessage | Record<string, unknown>): void {
    wsLink.broadcast(JSON.stringify(message));
  }

  return {
    handlers: [sseHandler, wsHandler] as const,
    emitSseInvalidate,
    emitSseBurst,
    emitWsMessage,
    getSseClientCount: () => sseClients.size,
    getWsClientCount: () => wsLink.clients.size,
    waitForSseClients: (minCount = 1, timeoutMs = 2000) =>
      waitForCondition(() => sseClients.size >= minCount, timeoutMs),
    waitForWsClients: (minCount = 1, timeoutMs = 2000) =>
      waitForCondition(() => wsLink.clients.size >= minCount, timeoutMs),
    reset() {
      for (const client of Array.from(sseClients)) {
        try {
          client.close();
        } catch {
          // ignore already-closed stream
        }
      }
      sseClients.clear();

      for (const client of Array.from(wsLink.clients)) {
        try {
          client.close();
        } catch {
          // ignore already-closed socket
        }
      }
    },
  };
}
