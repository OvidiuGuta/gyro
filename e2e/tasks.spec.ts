import { tasks } from '@gyro/mocks';
import { expect, test } from '@playwright/test';

test('the demo lists the tasks GET /api/tasks serves through its MSW worker', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('listitem')).toHaveText(tasks.map((task) => task.title));
});

test('the demo is styled by Tailwind, on a dark background', async ({ page }) => {
  await page.goto('/');

  // `bg-zinc-950` on the body, as Tailwind v4 defines it.
  await expect(page.locator('body')).toHaveCSS('background-color', 'oklch(0.141 0.005 285.823)');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-weight', '600');
});

test('moving from the list to a task and back reuses the cache, requesting each once', async ({
  page,
}) => {
  const requested: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/tasks')) requested.push(pathname);
  });
  const [, task] = tasks;
  const backToList = page.getByRole('link', { name: 'All tasks' });

  await page.goto('/');
  await page.getByRole('link', { name: task.title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(task.title);
  await backToList.click();
  await expect(page.getByRole('listitem')).toHaveText(tasks.map(({ title }) => title));
  await page.getByRole('link', { name: task.title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(task.title);
  await backToList.click();
  await expect(page.getByRole('listitem')).toHaveText(tasks.map(({ title }) => title));

  expect(requested).toEqual(['/api/tasks', `/api/tasks/${task.id}`]);
});

test('editing a task updates the persistent header and detail view live, and shows the updated task on the list', async ({
  page,
}) => {
  const [, task] = tasks;
  const openCount = page.locator('header [data-status-count="open"]');
  const doneCount = page.locator('header [data-status-count="done"]');
  const expectedOpen = tasks.filter(({ status }) => status === 'open').length;
  const expectedDone = tasks.filter(({ status }) => status === 'done').length;

  await page.goto(`/tasks/${task.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(task.title);
  await expect(openCount).toHaveText(String(expectedOpen));
  await expect(doneCount).toHaveText(String(expectedDone));

  await page.getByLabel('Task title').fill('Ship mutations and actions');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ship mutations and actions');

  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('button', { name: 'Mark open' })).toBeVisible();
  await expect(openCount).toHaveText(String(expectedOpen - 1));
  await expect(doneCount).toHaveText(String(expectedDone + 1));

  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(page.getByRole('listitem')).toHaveText(
    tasks.map((item) => (item.id === task.id ? 'Ship mutations and actions' : item.title)),
  );
});

test('clicking Refresh on a task detail page triggers a fresh GET via ref.invalidate()', async ({
  page,
}) => {
  const requested: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET' && pathname.startsWith('/api/')) requested.push(pathname);
  });
  const [, task] = tasks;

  await page.goto(`/tasks/${task.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(task.title);
  expect(requested.filter((path) => path === `/api/tasks/${task.id}`)).toHaveLength(1);

  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect
    .poll(() => requested.filter((path) => path === `/api/tasks/${task.id}`).length)
    .toBe(2);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(task.title);
});
