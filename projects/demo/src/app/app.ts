import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { injectAction, injectQuery } from 'ng-gyro';
import { OutlineButton } from './outline-button/outline-button';
import * as tasks from './tasks/tasks.api';
import type { RealtimeSimulationKind } from './tasks/tasks.api';

const TASK_DETAIL_ROUTE = /^\/tasks\/([^/?#]+)/;

/** The demo's shell: renders the persistent task count header, simulation toolbar, and routed page. */
@Component({
  selector: 'app-root',
  imports: [OutlineButton, RouterLink, RouterOutlet],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);

  /** Every task whatever tab is open, so the counts cover them all. Shares its entry with the All tab. */
  protected readonly tasks = injectQuery(tasks.list, () => undefined);
  protected readonly simulation = injectAction(tasks.simulateRealtime);
  protected readonly setSlowSaves = injectAction(tasks.setSlowSaves);
  protected readonly failNextSave = injectAction(tasks.failNextSave);

  /** Whether the server slows saves down, as its last answer confirmed it. */
  protected readonly slowSavesOn = computed(() => this.setSlowSaves.lastResult()?.enabled ?? false);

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

  protected toggleSlowSaves(): void {
    this.setSlowSaves.run({ enabled: !this.slowSavesOn() });
  }
}
