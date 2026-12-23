import { tasks } from '@gyro/mocks';
import { expect, test, type Page } from '@playwright/test';
import { trackSaves } from './track-saves';

// "Add 100 tasks" makes 103 tasks, which both pages show newest first: the feed 20 more at a time,
// the table 10 a page.

const [, target] = tasks;
const newestFirst = [...tasks].reverse().map(({ title }) => title);
/** The titles of the added tasks from id `newest` down to `oldest`. */
const titlesDown = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_value, index) => `Task ${newest - index}`);

const feedRows = (page: Page) => page.getByRole('listitem');
const tableTitles = (page: Page) => page.locator('tbody').getByRole('link');
const mainLink = (page: Page, name: 'Feed' | 'Table') =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
const tableLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Table pages' }).getByRole('link', { name, exact: true });

/** Records every read of the task list or of a page of it, as its query string. */
function trackReads(page: Page): string[] {
  const reads: string[] = [];
  page.on('request', (request) => {
    const { pathname, search } = new URL(request.url());
    if (request.method() === 'GET' && pathname === '/api/tasks') reads.push(search);
  });
  return reads;
}

/** Presses a simulation button, returning once the server has taken it. */
async function simulate(page: Page, name: string): Promise<void> {
  const taken = page.waitForResponse((response) => response.url().includes('/api/sim/'));
  await page.getByRole('button', { name }).click();
  await taken;
}

/** Opens the feed with the 20 newest of 103 tasks loaded, and returns its page reads from here on. */
async function openLongFeed(page: Page) {
  await page.goto('/feed');
  await expect(feedRows(page)).toHaveText(newestFirst);
  await simulate(page, 'Add 100 tasks');
  await expect(feedRows(page)).toHaveText(titlesDown(103, 84));
  const reads = trackReads(page);
  return () => reads.filter((search) => search.includes('take=20'));
}

const scrollToBottom = (page: Page) =>
  page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

/** Opens the feed, then the table, so both are cached, and ends on the table. */
async function openBothPages(page: Page): Promise<void> {
  const channelsReady = page.waitForResponse((response) => response.url().endsWith('/api/events'));
  await page.goto('/feed');
  await channelsReady;
  await expect(feedRows(page)).toHaveText(newestFirst);
  await mainLink(page, 'Table').click();
  await expect(tableTitles(page)).toHaveText(newestFirst);
}

test('scrolling the feed loads 20 more tasks at a time in place, until all are shown', async ({
  page,
}) => {
  const pageReads = await openLongFeed(page);

  for (const shown of [40, 60, 80, 100, 103]) {
    const lastTitle = await feedRows(page).last().innerText();
    await scrollToBottom(page);
    await expect(page.getByText(`${shown} of 103`)).toBeVisible();
    // The new rows went below, so what was the last row is still on screen.
    await expect(page.getByText(lastTitle, { exact: true })).toBeInViewport();
  }

  await expect(feedRows(page)).toHaveText([...titlesDown(103, 4), ...newestFirst]);
  await scrollToBottom(page);
  // The trigger is gone with the last page, so nothing is left to ask for more.
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  expect(pageReads()).toEqual([20, 40, 60, 80, 100].map((skip) => `?skip=${skip}&take=20`));
});

test('a failed page keeps the feed, and scrolling asks for nothing until Retry loads it', async ({
  page,
}) => {
  const pageReads = await openLongFeed(page);
  await simulate(page, 'Fail next page');

  await scrollToBottom(page);
  const failed = page.getByRole('alert').filter({ hasText: 'Could not load more.' });
  await expect(failed).toBeVisible();
  await expect(feedRows(page)).toHaveText(titlesDown(103, 84));
  await page.evaluate(() => scrollTo(0, 0));
  await expect(failed).not.toBeInViewport();
  await scrollToBottom(page);
  await expect(failed).toBeInViewport();
  expect(pageReads()).toEqual(['?skip=20&take=20']);

  await failed.getByRole('button', { name: 'Retry' }).click();

  await expect(feedRows(page)).toHaveText(titlesDown(103, 64));
  await expect(failed).toHaveCount(0);
  expect(pageReads()).toEqual(['?skip=20&take=20', '?skip=20&take=20']);
});

test('a table page keeps its rows, dimmed, until the next page has loaded', async ({ page }) => {
  await page.goto('/table');
  await simulate(page, 'Add 100 tasks');
  await expect(tableTitles(page)).toHaveText(titlesDown(103, 94));
  // With slow pages on, the server takes 1.5 s to answer.
  await simulate(page, 'Slow pages');
  const answered: string[] = [];
  page.on('response', (response) => answered.push(new URL(response.url()).search));
  const table = page.getByRole('table');
  // Counts the rows after every change to the page, so not even one blank frame goes unseen.
  const fewestRows = await page.evaluateHandle(() => {
    const seen = { rows: Infinity };
    new MutationObserver(() => {
      seen.rows = Math.min(seen.rows, document.querySelectorAll('tbody a').length);
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
    return seen;
  });

  await tableLink(page, 'Page 2').click();

  await expect(page).toHaveURL('/table?page=2');
  await expect(table).toHaveAttribute('aria-busy', 'true');
  await expect(tableTitles(page)).toHaveText(titlesDown(103, 94));
  expect(answered).toEqual([]);

  await expect(tableTitles(page)).toHaveText(titlesDown(93, 84));
  await expect(table).toHaveAttribute('aria-busy', 'false');
  expect(answered).toEqual(['?skip=10&take=10']);
  expect(await fewestRows.evaluate(({ rows }) => rows)).toBe(10);
});

test('an edit reaches the feed and the table before the server answers', async ({ page }) => {
  const answered = trackSaves(page);
  await openBothPages(page);
  await simulate(page, 'Slow saves');
  await page.getByRole('link', { name: target.title }).click();

  await page.getByLabel('Task title').fill('Edited title');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const edited = newestFirst.map((title) => (title === target.title ? 'Edited title' : title));
  await mainLink(page, 'Feed').click();
  await expect(feedRows(page)).toHaveText(edited);
  await mainLink(page, 'Table').click();
  await expect(tableTitles(page)).toHaveText(edited);
  expect(answered).toEqual([]);

  await expect.poll(() => answered).toEqual(['PATCH 200']);
  await expect(tableTitles(page)).toHaveText(edited);
  await mainLink(page, 'Feed').click();
  await expect(feedRows(page)).toHaveText(edited);
});

test('a delete reaches the feed and the table before the server answers', async ({ page }) => {
  const answered = trackSaves(page);
  await openBothPages(page);
  await simulate(page, 'Slow saves');
  await mainLink(page, 'Feed').click();

  await page.getByRole('button', { name: `Delete ${target.title}` }).click();

  const left = newestFirst.filter((title) => title !== target.title);
  await expect(feedRows(page)).toHaveText(left);
  await mainLink(page, 'Table').click();
  await expect(tableTitles(page)).toHaveText(left);
  expect(answered).toEqual([]);

  await expect(page.getByText('2 tasks')).toBeVisible();
  expect(answered).toEqual(['DELETE 204']);
  await expect(tableTitles(page)).toHaveText(left);
});

test('a WebSocket push reaches the feed and the table with no request', async ({ page }) => {
  const reads = trackReads(page);
  await openBothPages(page);
  // The header's full list, the feed's page and the table's page.
  const before = ['', '?skip=0&take=20', '?skip=0&take=10'];
  expect(reads).toEqual(before);

  await page.getByRole('button', { name: 'WS push' }).click();

  const pushed = newestFirst.map((title) =>
    title === target.title ? `${title} [WS v${target.version + 1}]` : title,
  );
  await expect(tableTitles(page)).toHaveText(pushed);
  await mainLink(page, 'Feed').click();
  await expect(feedRows(page)).toHaveText(pushed);
  expect(reads).toEqual(before);
});
