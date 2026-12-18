import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaygroundController, PlaygroundViewState } from './controller';
import { mountPlayground } from './render';

function createMockViewState(overrides: Partial<PlaygroundViewState> = {}): PlaygroundViewState {
  return {
    allTasks: {
      items: [
        {
          id: 'task-1',
          title: 'Design tag invalidation contract',
          status: 'open',
          updatedAt: '2026-01-01T10:00:00.000Z',
          version: 1,
        },
        {
          id: 'task-2',
          title: 'Wire MSW REST handlers',
          status: 'done',
          updatedAt: '2026-01-01T10:10:00.000Z',
          version: 1,
        },
      ],
      total: 2,
      status: 'success',
      isLoading: false,
    },
    openTasks: {
      items: [
        {
          id: 'task-1',
          title: 'Design tag invalidation contract',
          status: 'open',
          updatedAt: '2026-01-01T10:00:00.000Z',
          version: 1,
        },
      ],
      total: 1,
      status: 'success',
      isLoading: false,
    },
    doneTasks: {
      items: [
        {
          id: 'task-2',
          title: 'Wire MSW REST handlers',
          status: 'done',
          updatedAt: '2026-01-01T10:10:00.000Z',
          version: 1,
        },
      ],
      total: 1,
      status: 'success',
      isLoading: false,
    },
    selectedTask: {
      selectedId: 'task-1',
      task: {
        id: 'task-1',
        title: 'Design tag invalidation contract',
        status: 'open',
        updatedAt: '2026-01-01T10:00:00.000Z',
        version: 1,
      },
      status: 'success',
      isLoading: false,
    },
    summary: {
      data: { total: 2, open: 1, done: 1 },
      status: 'success',
      isLoading: false,
    },
    feed: {
      items: [
        {
          id: 'task-1',
          title: 'Design tag invalidation contract',
          status: 'open',
          updatedAt: '2026-01-01T10:00:00.000Z',
          version: 1,
        },
      ],
      pageCount: 1,
      hasNextPage: true,
      status: 'success',
      isLoading: false,
      isFetchingNextPage: false,
    },
    pollingActive: false,
    sseConnected: true,
    wsConnected: true,
    lastAction: 'Ready',
    lastError: null,
    requestTotal: 6,
    requestCountsByEndpoint: {
      'GET /api/tasks': 1,
      'GET /api/tasks/summary': 1,
    },
    inspector: {
      entries: [
        {
          kind: 'query',
          queryKey: 'tasks.summary',
          cacheKey: 'tasks.summary',
          tags: ['tasks:summary'],
          subscriberCount: 1,
          status: 'success',
          stale: false,
          inFlight: false,
          polling: false,
          optimisticLayerCount: 0,
        },
      ],
      tagIndex: {
        'tasks:summary': ['tasks.summary'],
      },
    },
    timeline: [
      {
        seq: 1,
        timestamp: 1000,
        type: 'fetch:start',
        queryKey: 'tasks.summary',
        cacheKey: 'tasks.summary',
      },
    ],
    ...overrides,
  };
}

function createMockController(initialState = createMockViewState()) {
  let state = initialState;
  const listeners = new Set<() => void>();

  const controller: PlaygroundController = {
    getViewState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    selectTask: vi.fn(),
    createTask: vi.fn(async (title, status = 'open') => ({
      id: 'task-99',
      title,
      status,
      updatedAt: '2026-01-01T11:00:00.000Z',
      version: 1,
    })),
    editTask: vi.fn(async (id, patch) => ({
      id,
      title: patch.title ?? 'Edited',
      status: patch.status ?? 'open',
      updatedAt: '2026-01-01T11:00:00.000Z',
      version: 2,
    })),
    deleteTask: vi.fn(async () => {}),
    togglePolling: vi.fn(() => true),
    emitSseSingle: vi.fn(),
    emitSseBurst: vi.fn(async () => {}),
    pushWsTaskUpdate: vi.fn(),
    triggerOptimisticFailureRace: vi.fn(async () => {}),
    loadNextPage: vi.fn(async () => {}),
    resetStore: vi.fn(async () => {}),
    clearTimeline: vi.fn(),
    clearRequests: vi.fn(),
    dispose: vi.fn(),
  };

  const emitState = (next: PlaygroundViewState) => {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  };

  return { controller, emitState };
}

describe('mountPlayground', () => {
  let container: HTMLDivElement | null = null;
  let unmount: (() => void) | null = null;

  afterEach(() => {
    unmount?.();
    unmount = null;
    container?.remove();
    container = null;
  });

  it('renders all 5 live panels and the inspector view (entries, tag mappings, timeline, request counts)', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const { controller } = createMockController();

    unmount = mountPlayground(container, controller);

    expect(container.querySelector('[data-panel="summary"]')?.textContent).toContain('Total');
    expect(container.querySelector('[data-panel="all-tasks"]')?.textContent).toContain(
      'Design tag invalidation contract',
    );
    expect(container.querySelector('[data-panel="filtered-lists"]')?.textContent).toContain(
      'Wire MSW REST handlers',
    );
    expect(container.querySelector('[data-panel="detail"]')?.textContent).toContain('task-1');
    expect(container.querySelector('[data-panel="feed"]')?.textContent).toContain('1 page');

    expect(container.querySelector('[data-inspector="requests"]')?.textContent).toContain(
      'GET /api/tasks/summary',
    );
    expect(container.querySelector('[data-inspector="entries"]')?.textContent).toContain(
      'tasks.summary',
    );
    expect(container.querySelector('[data-inspector="tags"]')?.textContent).toContain(
      'tasks:summary',
    );
    expect(container.querySelector('[data-inspector="timeline"]')?.textContent).toContain(
      '[fetch:start]',
    );
  });

  it('wires every interactive control button and form to the controller', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const { controller } = createMockController();

    unmount = mountPlayground(container, controller);

    // Action buttons
    (container.querySelector('[data-action="toggle-polling"]') as HTMLButtonElement).click();
    expect(controller.togglePolling).toHaveBeenCalledTimes(1);

    (container.querySelector('[data-action="sse-single"]') as HTMLButtonElement).click();
    expect(controller.emitSseSingle).toHaveBeenCalledTimes(1);

    (container.querySelector('[data-action="sse-burst"]') as HTMLButtonElement).click();
    expect(controller.emitSseBurst).toHaveBeenCalledTimes(1);

    (container.querySelector('[data-action="ws-update"]') as HTMLButtonElement).click();
    expect(controller.pushWsTaskUpdate).toHaveBeenCalledTimes(1);

    (container.querySelector('[data-action="optimistic-race"]') as HTMLButtonElement).click();
    expect(controller.triggerOptimisticFailureRace).toHaveBeenCalledTimes(1);

    (container.querySelector('[data-action="load-next-page"]') as HTMLButtonElement).click();
    expect(controller.loadNextPage).toHaveBeenCalledTimes(1);

    (container.querySelector('[data-action="reset-store"]') as HTMLButtonElement).click();
    expect(controller.resetStore).toHaveBeenCalledTimes(1);

    // Create task form
    const createInput = container.querySelector(
      'form[data-form="create-task"] input[name="title"]',
    ) as HTMLInputElement;
    createInput.value = 'New interactive task';
    const createForm = container.querySelector('form[data-form="create-task"]') as HTMLFormElement;
    createForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(controller.createTask).toHaveBeenCalledWith('New interactive task', 'open');
  });

  it('re-renders live panels and badges reactively when controller notifies', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const { controller, emitState } = createMockController();

    unmount = mountPlayground(container, controller);
    expect(container.querySelector('[data-slot="badges"]')?.textContent).toContain('Polling: off');

    emitState(
      createMockViewState({
        pollingActive: true,
        requestTotal: 12,
        summary: {
          data: { total: 9, open: 5, done: 4 },
          status: 'success',
          isLoading: false,
        },
      }),
    );

    expect(container.querySelector('[data-slot="badges"]')?.textContent).toContain('Polling: on');
    expect(container.querySelector('[data-slot="badges"]')?.textContent).toContain('Requests: 12');
    expect(container.querySelector('[data-panel="summary"]')?.textContent).toContain('9');
  });
});
