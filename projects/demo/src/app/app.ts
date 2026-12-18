import { Component, resource } from '@angular/core';
import type { Task } from '@gyro/mocks';
import { NG_GYRO } from 'ng-gyro';

/** The demo's root page: lists the tasks `GET /api/tasks` returns. */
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
}
