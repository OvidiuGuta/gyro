import { tasks } from '@gyro/mocks';
import { expect, test, type Page } from '@playwright/test';

const [, targetTask] = tasks;
const initialOpen = tasks.filter(({ status }) => status === 'open').length;
const initialDone = tasks.filter(({ status }) => status === 'done').length;

interface NetworkTracker {
  readonly taskGets: string[];
  readonly sseRequests: string[];
}

function trackNetwork(page: Page): NetworkTracker {
  const taskGets: string[] = [];
  const sseRequests: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET' && pathname.startsWith('/api/tasks')) {
      taskGets.push(pathname);
    }
    if (request.method() === 'GET' && pathname === '/api/events') {
      sseRequests.push(pathname);
    }
  });
  return { taskGets, sseRequests };
}

async function openTargetTaskWithChannelsReady(page: Page): Promise<void> {
  const sseReady = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/events',
  );
  await page.goto(`/tasks/${targetTask.id}`);
  await sseReady;

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(targetTask.title);
  await expect(page.locator('header [data-status-count="open"]')).toHaveText(String(initialOpen));
  await expect(page.locator('header [data-status-count="done"]')).toHaveText(String(initialDone));
}

test('SSE single update triggers a live refetch and updates header counts, detail, and list views', async ({
  page,
}) => {
  const network = trackNetwork(page);
  await openTargetTaskWithChannelsReady(page);
  expect(network.taskGets.filter((path) => path === '/api/tasks')).toHaveLength(1);
  expect(network.taskGets.filter((path) => path === `/api/tasks/${targetTask.id}`)).toHaveLength(1);

  await page.getByRole('button', { name: 'SSE update' }).click();

  const expectedTitle = `${targetTask.title} [SSE v${targetTask.version + 1}]`;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(expectedTitle);
  await expect(page.locator('header [data-status-count="open"]')).toHaveText(
    String(initialOpen - 1),
  );
  await expect(page.locator('header [data-status-count="done"]')).toHaveText(
    String(initialDone + 1),
  );
  await expect(page.getByRole('button', { name: 'Mark open' })).toBeVisible();

  expect(network.taskGets.filter((path) => path === '/api/tasks')).toHaveLength(2);
  expect(network.taskGets.filter((path) => path === `/api/tasks/${targetTask.id}`)).toHaveLength(2);

  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(page.getByRole('listitem')).toHaveText(
    tasks.map((item) => (item.id === targetTask.id ? expectedTitle : item.title)),
  );
});

test('SSE 10x burst coalesces into at most one GET refetch per active query and settles on the latest state', async ({
  page,
}) => {
  const network = trackNetwork(page);
  await openTargetTaskWithChannelsReady(page);

  await page.getByRole('button', { name: 'SSE 10x burst' }).click();

  const expectedTitle = `${targetTask.title} [Burst v${targetTask.version + 1}]`;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(expectedTitle);
  await expect(page.locator('header [data-status-count="open"]')).toHaveText(
    String(initialOpen - 1),
  );
  await expect(page.locator('header [data-status-count="done"]')).toHaveText(
    String(initialDone + 1),
  );

  // Wait past the 50ms coalescing window to ensure no delayed duplicate refetches fire.
  await page.waitForTimeout(150);
  expect(network.taskGets.filter((path) => path === '/api/tasks')).toHaveLength(2);
  expect(network.taskGets.filter((path) => path === `/api/tasks/${targetTask.id}`)).toHaveLength(2);

  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(page.getByRole('listitem')).toHaveText(
    tasks.map((item) => (item.id === targetTask.id ? expectedTitle : item.title)),
  );
});

test('SSE drop with missed server mutation catches up via automatic EventSource reconnect', async ({
  page,
}) => {
  const network = trackNetwork(page);
  await openTargetTaskWithChannelsReady(page);
  expect(network.sseRequests).toHaveLength(1);

  await page.getByRole('button', { name: 'SSE drop & reconnect' }).click();

  const expectedTitle = `${targetTask.title} [Recovered v${targetTask.version + 1}]`;
  await expect.poll(() => network.sseRequests.length).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(expectedTitle);
  await expect(page.locator('header [data-status-count="open"]')).toHaveText(
    String(initialOpen - 1),
  );
  await expect(page.locator('header [data-status-count="done"]')).toHaveText(
    String(initialDone + 1),
  );

  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(page.getByRole('listitem')).toHaveText(
    tasks.map((item) => (item.id === targetTask.id ? expectedTitle : item.title)),
  );
});

test('WebSocket push updates header counts, detail, and every filtered list with zero extra GET requests', async ({
  page,
}) => {
  const network = trackNetwork(page);
  await openTargetTaskWithChannelsReady(page);
  const titlesOf = (status: 'open' | 'done') =>
    tasks.filter((item) => item.status === status).map(({ title }) => title);
  const rows = page.getByRole('listitem');
  const tabs = page.getByRole('navigation', { name: 'Filter by status' });

  // Visit both filters, so their lists are cached, then come back to the detail page.
  await page.getByRole('link', { name: 'All tasks' }).click();
  await tabs.getByRole('link', { name: 'Done' }).click();
  await expect(rows).toHaveText(titlesOf('done'));
  await tabs.getByRole('link', { name: 'Open' }).click();
  await expect(rows).toHaveText(titlesOf('open'));
  await page.getByRole('link', { name: targetTask.title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(targetTask.title);
  // The header's full list, the two filtered lists and the detail.
  expect(network.taskGets).toHaveLength(4);

  await page.getByRole('button', { name: 'WS push' }).click();

  const expectedTitle = `${targetTask.title} [WS v${targetTask.version + 1}]`;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(expectedTitle);
  await expect(page.locator('header [data-status-count="open"]')).toHaveText(
    String(initialOpen - 1),
  );
  await expect(page.locator('header [data-status-count="done"]')).toHaveText(
    String(initialDone + 1),
  );
  await expect(page.getByRole('button', { name: 'Mark open' })).toBeVisible();

  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(page.getByRole('listitem')).toHaveText(
    tasks.map((item) => (item.id === targetTask.id ? expectedTitle : item.title)),
  );

  await tabs.getByRole('link', { name: 'Open' }).click();
  await expect(rows).toHaveText(titlesOf('open').filter((title) => title !== targetTask.title));
  await tabs.getByRole('link', { name: 'Done' }).click();
  await expect(rows).toHaveText([...titlesOf('done'), expectedTitle]);

  // Wait past any coalescing window to verify zero extra GET refetches were triggered.
  await page.waitForTimeout(150);
  expect(network.taskGets).toHaveLength(4);
});
