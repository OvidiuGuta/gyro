import { DatePipe } from '@angular/common';
import { Component, input, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TaskPage } from '@gyro/mocks';
import { injectQuery } from 'ng-gyro';
import { Alert } from '../../alert/alert';
import { StatusBadge } from '../status-badge/status-badge';
import * as tasks from '../tasks.api';
import { PageLinks } from './page-links/page-links';

/** Reads `?page=` from the URL. Anything but a whole number from 1 up shows the first page. */
function parsePage(value: unknown): number {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

/** The `/table` page: every task, newest first, in numbered pages. */
@Component({
  selector: 'app-task-table',
  imports: [Alert, DatePipe, PageLinks, RouterLink, StatusBadge],
  styleUrl: './task-table.css',
  templateUrl: './task-table.html',
})
export class TaskTable {
  /** The page number, bound from the `page` query parameter. */
  readonly page = input(1, { transform: parsePage });

  /** `pending` only while a new page loads, over the rows of the page before it. */
  protected readonly tasks = injectQuery(tasks.page, this.page, { keepPreviousData: true });

  /** Worked out from the last total seen, so the page links stay when a page fails to load. */
  protected readonly pageCount = linkedSignal<TaskPage | undefined, number>({
    source: this.tasks.data,
    computation: (loaded, last) =>
      loaded ? Math.ceil(loaded.total / tasks.TABLE_PAGE_SIZE) : (last?.value ?? 0),
  });
}
