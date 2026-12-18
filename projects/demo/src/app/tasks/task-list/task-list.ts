import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { injectQuery } from 'ng-gyro';
import * as tasks from '../tasks.api';

/** The `/` page: lists every task, each linking to its page, with how many are open and done. */
@Component({
  selector: 'app-task-list',
  imports: [RouterLink],
  styleUrl: './task-list.css',
  templateUrl: './task-list.html',
})
export class TaskList {
  protected readonly tasks = injectQuery(tasks.list);

  protected readonly statusCounts = computed(() => {
    const counts: Record<Task['status'], number> = { open: 0, done: 0 };
    for (const task of this.tasks.data() ?? []) counts[task.status]++;
    return counts;
  });
}
