import { Component, computed, inject } from '@angular/core';
import {
  type IsActiveMatchOptions,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import type { Task } from '@gyro/mocks';
import { injectAction, injectMutation, injectQuery } from 'ng-gyro';
import { OutlineButton } from './outline-button/outline-button';
import * as tasks from './tasks/tasks.api';
import type { RealtimeSimulationKind } from './tasks/tasks.api';

const TASK_DETAIL_ROUTE = /^\/tasks\/([^/?#]+)/;

/** A toolbar toggle for one of the mock server's slow settings. */
function injectSlowToggle(definition: typeof tasks.setSlowSaves) {
  const setting = injectAction(definition);
  /** Whether the setting is on, as the server's last answer confirmed it. */
  const isOn = computed(() => setting.lastResult()?.enabled ?? false);
  return {
    isOn,
    isPending: setting.isPending,
    status: setting.status,
    toggle: () => setting.run({ enabled: !isOn() }),
  };
}

/** The demo's shell: renders the persistent header with its links and task counts, simulation toolbar, and routed page. */
@Component({
  selector: 'app-root',
  imports: [OutlineButton, RouterLink, RouterLinkActive, RouterOutlet],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);

  protected readonly links = [
    { label: 'Tasks', path: '/' },
    { label: 'Feed', path: '/feed' },
    { label: 'Table', path: '/table' },
  ];
  /** Marks a header link on its own path only, whatever filter or page number the URL carries. */
  protected readonly linkActiveOptions: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };

  /** Every task whatever tab is open, so the counts cover them all. Shares its entry with the All tab. */
  protected readonly tasks = injectQuery(tasks.list, () => undefined);
  protected readonly simulation = injectAction(tasks.simulateRealtime);
  protected readonly slowSaves = injectSlowToggle(tasks.setSlowSaves);
  protected readonly failNextSave = injectAction(tasks.failNextSave);
  protected readonly addTasks = injectMutation(tasks.addTasks);
  protected readonly slowPages = injectSlowToggle(tasks.setSlowPages);
  protected readonly failNextPage = injectAction(tasks.failNextPage);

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
