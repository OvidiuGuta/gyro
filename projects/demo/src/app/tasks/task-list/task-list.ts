import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { injectQuery } from 'ng-gyro';
import * as tasks from '../tasks.api';
import { StatusTabs } from './status-tabs/status-tabs';

/** Reads `?status=` from the URL. Anything but a known status shows every task. */
function parseStatus(value: unknown): Task['status'] | undefined {
  return value === 'open' || value === 'done' ? value : undefined;
}

/** The `/` page: lists the tasks of the chosen status tab, each linking to its detail page. */
@Component({
  selector: 'app-task-list',
  imports: [RouterLink, StatusTabs],
  styleUrl: './task-list.css',
  templateUrl: './task-list.html',
})
export class TaskList {
  /** The chosen tab, bound from the `status` query parameter. */
  readonly status = input(undefined, { transform: parseStatus });

  protected readonly tasks = injectQuery(tasks.list, this.status);
}
