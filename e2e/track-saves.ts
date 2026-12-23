import type { Page } from '@playwright/test';

/** Records the status of every answered save, by its method. */
export function trackSaves(page: Page): string[] {
  const answered: string[] = [];
  page.on('response', (response) => {
    const method = response.request().method();
    if (method !== 'GET' && new URL(response.url()).pathname.startsWith('/api/tasks')) {
      answered.push(`${method} ${response.status()}`);
    }
  });
  return answered;
}
