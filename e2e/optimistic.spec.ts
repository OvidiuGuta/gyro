import { tasks } from '@gyro/mocks';
import { expect, test, type Page } from '@playwright/test';

// With slow saves on, the server takes 1.5 s to answer. A view that shows a change while
// `answered` is still empty therefore shows it before the server confirmed it.

const [, target] = tasks;
const titles = tasks.map(({ title }) => title);
const otherTitles = titles.filter((title) => title !== target.title);
const openTitles = tasks.filter(({ status }) => status === 'open').map(({ title }) => title);
const doneTitles = tasks.filter(({ status }) => status === 'done').map(({ title }) => title);

const tab = (page: Page, name: 'All' | 'Open' | 'Done') =>
  page.getByRole('navigation', { name: 'Filter by status' }).getByRole('link', { name });
const rows = (page: Page) => page.getByRole('listitem');

/** Records the status of every answered save, by its method. */
function trackSaves(page: Page): string[] {
  const answered: string[] = [];
  page.on('response', (response) => {
    const method = response.request().method();
    if (method !== 'GET' && new URL(response.url()).pathname.startsWith('/api/tasks')) {
      answered.push(`${method} ${response.status()}`);
    }
  });
  return answered;
}

async function expectCounts(page: Page, open: number, done: number): Promise<void> {
  await expect(page.locator('header [data-status-count="open"]')).toHaveText(String(open));
  await expect(page.locator('header [data-status-count="done"]')).toHaveText(String(done));
}

/** Opens the list with slow saves on and all three tabs cached, ending on All. */
async function openSlowDemo(page: Page): Promise<void> {
  await page.goto('/');
  await expect(rows(page)).toHaveText(titles);
  await tab(page, 'Open').click();
  await expect(rows(page)).toHaveText(openTitles);
  await tab(page, 'Done').click();
  await expect(rows(page)).toHaveText(doneTitles);
  await tab(page, 'All').click();
  await expect(rows(page)).toHaveText(titles);
  const slowSaves = page.getByRole('button', { name: 'Slow saves' });
  await slowSaves.click();
  await expect(slowSaves).toHaveAttribute('aria-pressed', 'true');
}

/** Makes the server refuse the next save, returning once it has agreed to. */
async function failNextSave(page: Page): Promise<void> {
  const armed = page.waitForResponse((response) => response.url().endsWith('/fail-next-save'));
  await page.getByRole('button', { name: 'Fail next save' }).click();
  await armed;
}

async function openTarget(page: Page): Promise<void> {
  await page.getByRole('link', { name: target.title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(target.title);
}

test('an edited title shows on the detail page and the list before the server answers', async ({
  page,
}) => {
  const answered = trackSaves(page);
  await openSlowDemo(page);
  await openTarget(page);

  await page.getByLabel('Task title').fill('Edited title');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const edited = titles.map((title) => (title === target.title ? 'Edited title' : title));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edited title');
  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(rows(page)).toHaveText(edited);
  expect(answered).toEqual([]);

  await expect.poll(() => answered).toEqual(['PATCH 200']);
  await expect(rows(page)).toHaveText(edited);
});

test('a task marked done moves from the Open to the Done filter before the server answers', async ({
  page,
}) => {
  const answered = trackSaves(page);
  await openSlowDemo(page);
  await openTarget(page);

  await page.getByRole('button', { name: 'Mark done' }).click();

  await expectCounts(page, openTitles.length - 1, doneTitles.length + 1);
  await page.getByRole('link', { name: 'All tasks' }).click();
  await tab(page, 'Open').click();
  await expect(rows(page)).toHaveText(openTitles.filter((title) => title !== target.title));
  await tab(page, 'Done').click();
  await expect(rows(page)).toHaveText([...doneTitles, target.title]);
  expect(answered).toEqual([]);

  await expect.poll(() => answered).toEqual(['PATCH 200']);
  await expect(rows(page)).toHaveText([...doneTitles, target.title]);
});

test('a failed edit shows at once, then rolls back on every view with an error message', async ({
  page,
}) => {
  const answered = trackSaves(page);
  await openSlowDemo(page);
  await openTarget(page);
  await failNextSave(page);

  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('button', { name: 'Mark open' })).toBeVisible();
  await expectCounts(page, openTitles.length - 1, doneTitles.length + 1);
  expect(answered).toEqual([]);

  await expect(page.getByText('Could not save changes.')).toBeVisible();
  await expect.poll(() => answered).toEqual(['PATCH 500']);
  await expect(page.getByRole('button', { name: 'Mark done' })).toBeVisible();
  await expectCounts(page, openTitles.length, doneTitles.length);
  await page.getByRole('link', { name: 'All tasks' }).click();
  await tab(page, 'Done').click();
  await expect(rows(page)).toHaveText(doneTitles);
  await tab(page, 'Open').click();
  await expect(rows(page)).toHaveText(openTitles);
});

test('a new task shows in the list before the server answers, then becomes the saved one', async ({
  page,
}) => {
  const answered = trackSaves(page);
  await openSlowDemo(page);
  await tab(page, 'Open').click();

  await page.getByLabel('New task').fill('Fresh task');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(rows(page)).toHaveText([...openTitles, 'Fresh task']);
  await expectCounts(page, openTitles.length + 1, doneTitles.length);
  const link = page.getByRole('link', { name: 'Fresh task' });
  await expect(link).toHaveCount(0);
  expect(answered).toEqual([]);

  await expect(link).toHaveCount(1);
  await expect.poll(() => answered).toEqual(['POST 201']);
  await expect(rows(page)).toHaveText([...openTitles, 'Fresh task']);
  await link.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fresh task');
});

test('a deleted task leaves the list before the server answers, and comes back with an error message when that fails', async ({
  page,
}) => {
  const answered = trackSaves(page);
  await openSlowDemo(page);
  await failNextSave(page);
  const remove = page.getByRole('button', { name: `Delete ${target.title}` });

  await remove.click();
  await expect(rows(page)).toHaveText(otherTitles);
  expect(answered).toEqual([]);
  await expect(page.getByRole('alert')).toHaveText(`Could not delete "${target.title}".`);
  await expect(rows(page)).toHaveText(titles);
  await expect.poll(() => answered).toEqual(['DELETE 500']);

  await remove.click();
  await expect(rows(page)).toHaveText(otherTitles);
  await expectCounts(page, openTitles.length - 1, doneTitles.length);
  await tab(page, 'Open').click();
  await expect(rows(page)).toHaveText(openTitles.filter((title) => title !== target.title));
  expect(answered).toEqual(['DELETE 500']);

  await expect.poll(() => answered).toEqual(['DELETE 500', 'DELETE 204']);
  await tab(page, 'All').click();
  await expect(rows(page)).toHaveText(otherTitles);
});
