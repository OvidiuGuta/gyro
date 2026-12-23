import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { StatusDot } from '../status-dot/status-dot';

interface StatusTab {
  readonly label: string;
  readonly status: Task['status'] | undefined;
}

/** Links that filter the task list by status. The chosen one lives in the URL, `/?status=open`. */
@Component({
  selector: 'app-status-tabs',
  imports: [RouterLink, StatusDot],
  styleUrl: './status-tabs.css',
  templateUrl: './status-tabs.html',
})
export class StatusTabs {
  /** The status being shown, or `undefined` for every task. */
  readonly current = input.required<Task['status'] | undefined>();

  protected readonly tabs: readonly StatusTab[] = [
    { label: 'All', status: undefined },
    { label: 'Open', status: 'open' },
    { label: 'Done', status: 'done' },
  ];
}
