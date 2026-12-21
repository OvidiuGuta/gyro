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
    if (pathname.startsWith('/api/')) requested.push(pathname);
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
