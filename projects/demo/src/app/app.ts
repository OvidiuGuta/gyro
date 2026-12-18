import { Component, computed, resource } from '@angular/core';
import type { Task } from '@gyro/mocks';
import { NG_GYRO } from 'ng-gyro';

/** The demo's root page: lists the tasks `GET /api/tasks` returns, with how many are open and done. */
@Component({
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly library = NG_GYRO;

  protected readonly tasks = resource({
    loader: async ({ abortSignal }) => {
      const response = await fetch('/api/tasks', { signal: abortSignal });
      if (!response.ok) throw new Error(`GET /api/tasks failed with ${response.status}`);
      return (await response.json()) as Task[];
    },
  });

  protected readonly statusCounts = computed(() => {
    const counts: Record<Task['status'], number> = { open: 0, done: 0 };
    for (const task of this.tasks.hasValue() ? this.tasks.value() : []) counts[task.status]++;
    return counts;
  });
}
