import { tasks } from '@gyro/mocks';
import { expect, test } from '@playwright/test';

test('the demo lists the tasks GET /api/tasks serves through its MSW worker', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('listitem')).toHaveText(tasks.map((task) => task.title));
});
