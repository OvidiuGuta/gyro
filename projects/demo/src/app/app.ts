import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { injectAction, injectQuery } from 'ng-gyro';
import * as tasks from './tasks/tasks.api';
import type { RealtimeSimulationKind } from './tasks/tasks.api';

const TASK_DETAIL_ROUTE = /^\/tasks\/([^/?#]+)/;

/** The demo's shell: renders the persistent task count header, realtime simulation toolbar, and routed page. */
@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);

  protected readonly tasks = injectQuery(tasks.list);
  protected readonly simulation = injectAction(tasks.simulateRealtime);

  protected readonly statusCounts = computed(() => {
    const counts: Record<Task['status'], number> = { open: 0, done: 0 };
    for (const task of this.tasks.data() ?? []) counts[task.status]++;
    return counts;
  });

  protected simulate(kind: RealtimeSimulationKind): void {
    const match = TASK_DETAIL_ROUTE.exec(this.router.url);
    const id = match ? decodeURIComponent(match[1]) : undefined;
    this.simulation.run(id ? { kind, id } : { kind });
  }
}
