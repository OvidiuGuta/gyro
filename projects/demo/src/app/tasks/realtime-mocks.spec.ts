import {
  createRealtimeHandlers,
  handlers,
  realtimeHandlers,
  resetTaskStore,
  tasks as seed,
  type Task,
} from '@gyro/mocks';
import type { HttpHandler } from 'msw';

function findHttpHandler(
  list: readonly unknown[],
  method: string,
  path: string,
): HttpHandler | undefined {
  return list.find(
    (entry): entry is HttpHandler =>
      typeof entry === 'object' &&
      entry !== null &&
      'info' in entry &&
      typeof entry.info === 'object' &&
      entry.info !== null &&
      'method' in entry.info &&
      'path' in entry.info &&
      entry.info.method === method &&
      entry.info.path === path,
  );
}

function requireHttpHandler(list: readonly unknown[], method: string, path: string): HttpHandler {
  const found = findHttpHandler(list, method, path);
  if (!found) throw new Error(`Expected ${method} ${path} handler`);
  return found;
}

async function runHttp(handler: HttpHandler, request: Request): Promise<Response> {
  const result = await handler.run({
    request,
    requestId: 'test-req',
    resolutionContext: { baseUrl: 'http://localhost', quiet: true },
  });
  if (!result?.response) throw new Error('Expected handler to produce a Response');
  return result.response;
}

async function readTaskJson(response: Response): Promise<Task> {
  // Fetch `Response.json()` is typed as `Promise<unknown>`; these handlers always serialize `Task`.
  return (await response.json()) as Task;
}

async function readChunkText(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const { value, done } = await reader.read();
  if (done || !value) return '';
  return new TextDecoder().decode(value);
}

describe('@gyro/mocks realtimeHandlers', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetTaskStore();
  });

  it('keeps handlers HTTP-only and exports realtimeHandlers safely as empty in Node without EventSource', () => {
    expect(findHttpHandler(handlers, 'GET', '/api/events')).toBeUndefined();
    expect(findHttpHandler(handlers, 'POST', '/api/sim/sse-update')).toBeUndefined();
    expect(realtimeHandlers).toEqual([]);
  });

  it('streams SSE retry on connect, pushes single and 10x burst invalidations, and closes on drop against the shared taskStore', async () => {
    // MSW's `sse()` constructor checks `typeof EventSource !== 'undefined'`; stub it in Node to exercise the handler.
    vi.stubGlobal('EventSource', class {});

    const built = createRealtimeHandlers();
    const sseHandler = requireHttpHandler(built, 'GET', '/api/events');
    const sseUpdate = requireHttpHandler(built, 'POST', '/api/sim/sse-update');
    const sseBurst = requireHttpHandler(built, 'POST', '/api/sim/sse-burst');
    const sseDrop = requireHttpHandler(built, 'POST', '/api/sim/sse-drop');
    const getTask = requireHttpHandler(handlers, 'GET', '/api/tasks/:id');

    const sseResponse = await runHttp(
      sseHandler,
      new Request('http://localhost/api/events', {
        headers: { accept: 'text/event-stream' },
      }),
    );
    const reader = sseResponse.body?.getReader();
    if (!reader) throw new Error('Expected SSE response stream reader');

    // Initial connect sends a short retry directive for fast reconnect.
    const initialFrame = await readChunkText(reader);
    expect(initialFrame).toMatch(/^retry:\d+\n\n$/);

    // Single update mutates taskStore and emits 1 SSE task:changed event.
    const updateResponse = await runHttp(
      sseUpdate,
      new Request('http://localhost/api/sim/sse-update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: '2' }),
      }),
    );
    const updatedTask = await readTaskJson(updateResponse);
    expect(updatedTask.id).toBe('2');
    expect(updatedTask.status).toBe('done');
    expect(updatedTask.version).toBe(seed[1].version + 1);

    const singleFrame = await readChunkText(reader);
    expect(singleFrame).toContain('event:task:changed');
    expect(singleFrame).toContain('"taskId":"2"');

    // Shared taskStore reflects the mutation via HTTP GET.
    const fetchedAfterUpdate = await runHttp(getTask, new Request('http://localhost/api/tasks/2'));
    expect(await fetchedAfterUpdate.json()).toEqual(updatedTask);

    // 10x burst mutates taskStore and emits 10 SSE task:changed events.
    const burstResponse = await runHttp(
      sseBurst,
      new Request('http://localhost/api/sim/sse-burst', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: '2' }),
      }),
    );
    const burstTask = await readTaskJson(burstResponse);
    expect(burstTask.status).toBe('open');
    expect(burstTask.version).toBe(updatedTask.version + 1);

    let burstFrames = '';
    for (let i = 0; i < 10; i++) {
      burstFrames += await readChunkText(reader);
    }
    expect(burstFrames.match(/event:task:changed/g)).toHaveLength(10);

    // Drop mutates taskStore without sending any invalidation event and closes the SSE stream.
    const dropResponse = await runHttp(
      sseDrop,
      new Request('http://localhost/api/sim/sse-drop', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: '2' }),
      }),
    );
    const droppedTask = await readTaskJson(dropResponse);
    expect(droppedTask.status).toBe('done');
    expect(droppedTask.version).toBe(burstTask.version + 1);

    const afterDrop = await reader.read();
    expect(afterDrop.done).toBe(true);
  });

  it('mutates taskStore on POST /api/sim/ws-push, broadcasts over /ws/updates, and returns 404 for unknown task ids', async () => {
    // MSW's `sse()` constructor checks `typeof EventSource !== 'undefined'`; stub it in Node to exercise the handler.
    vi.stubGlobal('EventSource', class {});

    const built = createRealtimeHandlers();
    const wsPush = requireHttpHandler(built, 'POST', '/api/sim/ws-push');
    const getTask = requireHttpHandler(handlers, 'GET', '/api/tasks/:id');
    const wsHandler = built.find(
      (entry) => typeof entry === 'object' && entry !== null && 'kind' in entry && entry.kind === 'websocket',
    );
    expect(wsHandler).toBeDefined();

    const pushResponse = await runHttp(
      wsPush,
      new Request('http://localhost/api/sim/ws-push', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
    );
    const pushedTask = await readTaskJson(pushResponse);
    expect(pushedTask.id).toBe('2');
    expect(pushedTask.status).toBe('done');
    expect(pushedTask.version).toBe(seed[1].version + 1);

    const fetched = await runHttp(getTask, new Request('http://localhost/api/tasks/2'));
    expect(await fetched.json()).toEqual(pushedTask);

    const missing = await runHttp(
      wsPush,
      new Request('http://localhost/api/sim/ws-push', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'missing' }),
      }),
    );
    expect(missing.status).toBe(404);
  });

  it('runs realtime simulations at once while saves are slow, without using up the failing save', async () => {
    // Frozen time: a simulation that waited for the slow-saves delay would never answer.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // MSW's `sse()` constructor checks `typeof EventSource !== 'undefined'`; stub it in Node to exercise the handler.
    vi.stubGlobal('EventSource', class {});
    const built = createRealtimeHandlers();
    await fetch('/api/sim/slow-saves', { method: 'POST', body: '{"enabled":true}' });
    await fetch('/api/sim/fail-next-save', { method: 'POST' });

    for (const kind of ['sse-update', 'sse-burst', 'sse-drop', 'ws-push']) {
      const path = `/api/sim/${kind}`;
      const response = await runHttp(
        requireHttpHandler(built, 'POST', path),
        new Request(`http://localhost${path}`, { method: 'POST' }),
      );
      expect(response.status).toBe(200);
    }

    await fetch('/api/sim/slow-saves', { method: 'POST', body: '{"enabled":false}' });
    const save = await fetch('/api/tasks/2', { method: 'PATCH', body: '{"title":"Lost"}' });
    expect(save.status).toBe(500);
  });
});
