import { Component, computed } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { injectQuery } from 'ng-gyro';
import * as tasks from './tasks/tasks.api';

/** The demo's shell: renders the persistent task count header and the routed page. */
@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly tasks = injectQuery(tasks.list);

  protected readonly statusCounts = computed(() => {
    const counts: Record<Task['status'], number> = { open: 0, done: 0 };
    for (const task of this.tasks.data() ?? []) counts[task.status]++;
    return counts;
  });
}
