import type { Task, TaskStatus } from '../domain/task';
import { formatTimeline } from '../engine/client';
import type { PlaygroundController, PlaygroundViewState } from './controller';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderTaskRow(task: Task, selectedId: string, showActions: boolean): string {
  const isSelected = task.id === selectedId;
  const nextStatus: TaskStatus = task.status === 'open' ? 'done' : 'open';
  const actions = showActions
    ? `<span class="task-actions">
        <button type="button" data-action="select-task" data-id="${escapeHtml(task.id)}">Inspect</button>
        <button type="button" data-action="toggle-status" data-id="${escapeHtml(task.id)}" data-next-status="${nextStatus}">${task.status === 'open' ? 'Complete' : 'Reopen'}</button>
        <button type="button" class="danger" data-action="delete-task" data-id="${escapeHtml(task.id)}">Delete</button>
      </span>`
    : `<span class="task-actions">
        <button type="button" data-action="select-task" data-id="${escapeHtml(task.id)}">Inspect</button>
      </span>`;

  return `<li class="task-row ${isSelected ? 'selected' : ''}">
    <span class="task-main">
      <span class="pill pill-${task.status}">${task.status}</span>
      <code class="task-id">${escapeHtml(task.id)}</code>
      <span class="task-title">${escapeHtml(task.title)}</span>
      <span class="task-meta">v${task.version}</span>
    </span>
    ${actions}
  </li>`;
}

function buildShell(): string {
  return `
    <div class="pg-shell">
      <header class="pg-header">
        <div>
          <h1>Gyro Sync Model Spike</h1>
          <p class="pg-subtitle">Interactive tag-invalidation playground · MSW REST + real EventSource &amp; WebSocket</p>
        </div>
        <div class="pg-badges" data-slot="badges"></div>
      </header>

      <section class="pg-controls">
        <form class="pg-create-form" data-form="create-task">
          <input type="text" name="title" placeholder="New task title..." required />
          <select name="status" aria-label="Initial task status">
            <option value="open">open</option>
            <option value="done">done</option>
          </select>
          <button type="submit" class="primary">Create Task</button>
        </form>

        <div class="pg-action-bar">
          <button type="button" data-action="toggle-polling">Toggle Polling</button>
          <button type="button" data-action="sse-single">Emit Single SSE Invalidation</button>
          <button type="button" data-action="sse-burst">Emit 10× SSE Burst</button>
          <button type="button" data-action="ws-update">Push WS Task Update</button>
          <button type="button" class="warn" data-action="optimistic-race">Failing Optimistic + SSE Race</button>
          <button type="button" data-action="reset-store">Reset Mock Store</button>
        </div>

        <div class="pg-status-line" data-slot="status-line"></div>
      </section>

      <div class="pg-grid">
        <div class="pg-column">
          <section class="pg-card" data-panel="summary">
            <div class="pg-card-head">
              <h2>Summary</h2>
              <code class="pg-key">tasks.summary</code>
            </div>
            <div data-slot="summary"></div>
          </section>

          <section class="pg-card" data-panel="detail">
            <div class="pg-card-head">
              <h2>Selected Task Detail</h2>
              <code class="pg-key">tasks.byId</code>
            </div>
            <div data-slot="detail"></div>
            <form class="pg-detail-form" data-form="edit-task">
              <input type="text" name="title" placeholder="Rename selected task..." />
              <select name="status" aria-label="Task status">
                <option value="">keep status</option>
                <option value="open">open</option>
                <option value="done">done</option>
              </select>
              <button type="submit">Update Selected</button>
            </form>
          </section>

          <section class="pg-card" data-panel="all-tasks">
            <div class="pg-card-head">
              <h2>All Tasks</h2>
              <code class="pg-key">tasks.list({})</code>
            </div>
            <div data-slot="all-tasks"></div>
          </section>

          <section class="pg-card" data-panel="filtered-lists">
            <div class="pg-card-head">
              <h2>Filtered Lists (Fine-Grained Tags)</h2>
              <code class="pg-key">tasks.listFiltered</code>
            </div>
            <div class="pg-split" data-slot="filtered-lists"></div>
          </section>

          <section class="pg-card" data-panel="feed">
            <div class="pg-card-head">
              <h2>Paginated Feed</h2>
              <code class="pg-key">tasks.feed({ limit: 2 })</code>
            </div>
            <div data-slot="feed"></div>
            <div class="pg-card-foot">
              <button type="button" data-action="load-next-page">Load Next Page</button>
            </div>
          </section>
        </div>

        <aside class="pg-column pg-inspector" data-panel="inspector">
          <section class="pg-card">
            <div class="pg-card-head">
              <h2>Network Request Counts</h2>
              <button type="button" class="small" data-action="clear-requests">Clear</button>
            </div>
            <div data-inspector="requests"></div>
          </section>

          <section class="pg-card">
            <div class="pg-card-head">
              <h2>Active Queries &amp; Cache Entries</h2>
              <span class="pg-muted" data-slot="entry-count"></span>
            </div>
            <div data-inspector="entries"></div>
          </section>

          <section class="pg-card">
            <div class="pg-card-head">
              <h2>Tag-to-Query Mappings</h2>
            </div>
            <div data-inspector="tags"></div>
          </section>

          <section class="pg-card">
            <div class="pg-card-head">
              <h2>Event-to-Fetch Timeline</h2>
              <button type="button" class="small" data-action="clear-timeline">Clear</button>
            </div>
            <pre class="pg-timeline" data-inspector="timeline"></pre>
          </section>
        </aside>
      </div>
    </div>
  `;
}

function renderState(root: HTMLElement, state: PlaygroundViewState): void {
  const slot = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
    root.querySelector<T>(selector);

  // Header badges
  const badgesEl = slot('[data-slot="badges"]');
  if (badgesEl) {
    badgesEl.innerHTML = `
      <span class="badge ${state.sseConnected ? 'ok' : 'off'}">SSE: ${state.sseConnected ? 'connected' : 'disconnected'}</span>
      <span class="badge ${state.wsConnected ? 'ok' : 'off'}">WS: ${state.wsConnected ? 'connected' : 'disconnected'}</span>
      <span class="badge ${state.pollingActive ? 'ok' : 'off'}">Polling: ${state.pollingActive ? 'on' : 'off'}</span>
      <span class="badge info">Requests: ${state.requestTotal}</span>
    `;
  }

  // Status line
  const statusEl = slot('[data-slot="status-line"]');
  if (statusEl) {
    const errHtml = state.lastError
      ? `<span class="pg-error">Error: ${escapeHtml(state.lastError)}</span>`
      : '';
    statusEl.innerHTML = `<span class="pg-action-msg">${escapeHtml(state.lastAction)}</span>${errHtml}`;
  }

  // Toggle polling button label
  const pollBtn = slot<HTMLButtonElement>('[data-action="toggle-polling"]');
  if (pollBtn) {
    pollBtn.textContent = state.pollingActive ? 'Stop Polling' : 'Start Polling';
  }

  // Summary panel
  const summaryEl = slot('[data-slot="summary"]');
  if (summaryEl) {
    const s = state.summary.data;
    summaryEl.innerHTML = s
      ? `<div class="pg-metrics">
          <div class="metric"><span class="metric-label">Total</span><strong>${s.total}</strong></div>
          <div class="metric"><span class="metric-label">Open</span><strong>${s.open}</strong></div>
          <div class="metric"><span class="metric-label">Done</span><strong>${s.done}</strong></div>
        </div>`
      : `<p class="pg-muted">Status: ${state.summary.status}</p>`;
  }

  // Selected detail panel
  const detailEl = slot('[data-slot="detail"]');
  if (detailEl) {
    const task = state.selectedTask.task;
    detailEl.innerHTML = task
      ? `<dl class="pg-detail-list">
          <div><dt>ID</dt><dd><code>${escapeHtml(task.id)}</code></dd></div>
          <div><dt>Title</dt><dd>${escapeHtml(task.title)}</dd></div>
          <div><dt>Status</dt><dd><span class="pill pill-${task.status}">${task.status}</span></dd></div>
          <div><dt>Version</dt><dd>v${task.version}</dd></div>
          <div><dt>Updated</dt><dd><code>${escapeHtml(task.updatedAt)}</code></dd></div>
        </dl>`
      : `<p class="pg-muted">Selected ${escapeHtml(state.selectedTask.selectedId)} (${state.selectedTask.status})</p>`;
  }

  // All tasks panel
  const allEl = slot('[data-slot="all-tasks"]');
  if (allEl) {
    allEl.innerHTML =
      state.allTasks.items.length > 0
        ? `<ul class="task-list">${state.allTasks.items
            .map((t) => renderTaskRow(t, state.selectedTask.selectedId, true))
            .join('')}</ul>`
        : `<p class="pg-muted">No tasks (${state.allTasks.status})</p>`;
  }

  // Filtered lists panel
  const filteredEl = slot('[data-slot="filtered-lists"]');
  if (filteredEl) {
    const openRows =
      state.openTasks.items.length > 0
        ? state.openTasks.items
            .map((t) => renderTaskRow(t, state.selectedTask.selectedId, false))
            .join('')
        : '<li class="pg-muted">No open tasks</li>';
    const doneRows =
      state.doneTasks.items.length > 0
        ? state.doneTasks.items
            .map((t) => renderTaskRow(t, state.selectedTask.selectedId, false))
            .join('')
        : '<li class="pg-muted">No done tasks</li>';

    filteredEl.innerHTML = `
      <div>
        <h3>Open (${state.openTasks.items.length})</h3>
        <ul class="task-list compact">${openRows}</ul>
      </div>
      <div>
        <h3>Done (${state.doneTasks.items.length})</h3>
        <ul class="task-list compact">${doneRows}</ul>
      </div>
    `;
  }

  // Paginated feed panel
  const feedEl = slot('[data-slot="feed"]');
  if (feedEl) {
    const pageLabel = state.feed.pageCount === 1 ? '1 page' : `${state.feed.pageCount} pages`;
    const rows =
      state.feed.items.length > 0
        ? state.feed.items
            .map((t) => renderTaskRow(t, state.selectedTask.selectedId, false))
            .join('')
        : '<li class="pg-muted">No items loaded</li>';
    feedEl.innerHTML = `
      <p class="pg-muted">Loaded ${pageLabel} · ${state.feed.items.length} items · hasNextPage: ${String(state.feed.hasNextPage)}</p>
      <ul class="task-list compact">${rows}</ul>
    `;
  }

  const loadMoreBtn = slot<HTMLButtonElement>('[data-action="load-next-page"]');
  if (loadMoreBtn) {
    loadMoreBtn.disabled = !state.feed.hasNextPage || state.feed.isFetchingNextPage;
    loadMoreBtn.textContent = state.feed.isFetchingNextPage
      ? 'Loading next page...'
      : state.feed.hasNextPage
        ? 'Load Next Page'
        : 'All Pages Loaded';
  }

  // Inspector: Requests
  const requestsEl = slot('[data-inspector="requests"]');
  if (requestsEl) {
    const pairs = Object.entries(state.requestCountsByEndpoint).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    requestsEl.innerHTML =
      pairs.length > 0
        ? `<p class="pg-muted">Total HTTP requests: <strong>${state.requestTotal}</strong></p>
           <ul class="kv-list">${pairs
             .map(
               ([endpoint, count]) =>
                 `<li><code>${escapeHtml(endpoint)}</code><strong>${count}</strong></li>`,
             )
             .join('')}</ul>`
        : '<p class="pg-muted">No requests recorded</p>';
  }

  // Inspector: Entries
  const entryCountEl = slot('[data-slot="entry-count"]');
  if (entryCountEl) {
    const activeCount = state.inspector.entries.filter((e) => e.subscriberCount > 0).length;
    entryCountEl.textContent = `${activeCount} active / ${state.inspector.entries.length} cached`;
  }

  const entriesEl = slot('[data-inspector="entries"]');
  if (entriesEl) {
    entriesEl.innerHTML =
      state.inspector.entries.length > 0
        ? `<table class="pg-table">
            <thead>
              <tr>
                <th>Cache Key</th>
                <th>Subs</th>
                <th>Status</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              ${state.inspector.entries
                .map((entry) => {
                  const flags: string[] = [];
                  if (entry.stale) flags.push('stale');
                  if (entry.inFlight) flags.push('in-flight');
                  if (entry.polling) flags.push('polling');
                  if (entry.optimisticLayerCount > 0) {
                    flags.push(`opt:${entry.optimisticLayerCount}`);
                  }
                  if (entry.kind === 'paginated') {
                    flags.push(`pages:${entry.pageCount ?? 0}`);
                  }
                  return `<tr>
                    <td><code>${escapeHtml(entry.cacheKey)}</code></td>
                    <td>${entry.subscriberCount}</td>
                    <td>${entry.status}</td>
                    <td>${flags.length > 0 ? escapeHtml(flags.join(', ')) : '—'}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`
        : '<p class="pg-muted">Cache empty</p>';
  }

  // Inspector: Tag mappings
  const tagsEl = slot('[data-inspector="tags"]');
  if (tagsEl) {
    const tagEntries = Object.entries(state.inspector.tagIndex);
    tagsEl.innerHTML =
      tagEntries.length > 0
        ? `<ul class="tag-map">${tagEntries
            .map(
              ([tag, keys]) =>
                `<li><code class="tag-pill">${escapeHtml(tag)}</code> → <span class="tag-targets">${keys.map((k) => `<code>${escapeHtml(k)}</code>`).join(', ')}</span></li>`,
            )
            .join('')}</ul>`
        : '<p class="pg-muted">No tags indexed</p>';
  }

  // Inspector: Timeline
  const timelineEl = slot('[data-inspector="timeline"]');
  if (timelineEl) {
    const formatted = formatTimeline(state.timeline);
    timelineEl.textContent = formatted || '(timeline empty)';
    timelineEl.scrollTop = timelineEl.scrollHeight;
  }
}

export function mountPlayground(
  root: HTMLElement,
  controller: PlaygroundController,
): () => void {
  root.innerHTML = buildShell();

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>('button[data-action]');
    if (!button) {
      return;
    }

    const action = button.dataset.action;
    const id = button.dataset.id;

    switch (action) {
      case 'toggle-polling':
        controller.togglePolling();
        break;
      case 'sse-single':
        controller.emitSseSingle();
        break;
      case 'sse-burst':
        void controller.emitSseBurst();
        break;
      case 'ws-update':
        controller.pushWsTaskUpdate();
        break;
      case 'optimistic-race':
        void controller.triggerOptimisticFailureRace();
        break;
      case 'load-next-page':
        void controller.loadNextPage();
        break;
      case 'reset-store':
        void controller.resetStore();
        break;
      case 'clear-timeline':
        controller.clearTimeline();
        break;
      case 'clear-requests':
        controller.clearRequests();
        break;
      case 'select-task':
        if (id) {
          controller.selectTask(id);
        }
        break;
      case 'toggle-status':
        if (id) {
          const nextStatus = button.dataset.nextStatus as TaskStatus | undefined;
          if (nextStatus === 'open' || nextStatus === 'done') {
            void controller.editTask(id, { status: nextStatus });
          }
        }
        break;
      case 'delete-task':
        if (id) {
          void controller.deleteTask(id);
        }
        break;
      default:
        break;
    }
  };

  const onSubmit = (event: Event) => {
    const form = event.target as HTMLFormElement | null;
    if (!form) {
      return;
    }
    event.preventDefault();

    if (form.dataset.form === 'create-task') {
      const formData = new FormData(form);
      const title = String(formData.get('title') ?? '').trim();
      const status = (formData.get('status') === 'done' ? 'done' : 'open') as TaskStatus;
      if (!title) {
        return;
      }
      void controller.createTask(title, status).then(() => {
        form.reset();
      });
      return;
    }

    if (form.dataset.form === 'edit-task') {
      const formData = new FormData(form);
      const title = String(formData.get('title') ?? '').trim();
      const statusRaw = String(formData.get('status') ?? '');
      const selectedId = controller.getViewState().selectedTask.selectedId;
      const patch: { title?: string; status?: TaskStatus } = {};
      if (title) {
        patch.title = title;
      }
      if (statusRaw === 'open' || statusRaw === 'done') {
        patch.status = statusRaw;
      }
      if (!patch.title && !patch.status) {
        return;
      }
      void controller.editTask(selectedId, patch).then(() => {
        form.reset();
      });
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);

  renderState(root, controller.getViewState());
  const unsubscribe = controller.subscribe(() => {
    renderState(root, controller.getViewState());
  });

  return () => {
    unsubscribe();
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
  };
}
