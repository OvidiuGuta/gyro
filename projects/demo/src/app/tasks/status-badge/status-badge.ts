import { Component, input } from '@angular/core';
import type { Task } from '@gyro/mocks';
import { StatusDot } from '../task-list/status-dot/status-dot';

/** A task's status as a colored pill. It takes no box of its own, so the pill sits right in its parent. */
@Component({
  selector: 'app-status-badge',
  imports: [StatusDot],
  styleUrl: './status-badge.css',
  templateUrl: './status-badge.html',
  host: { class: 'contents' },
})
export class StatusBadge {
  readonly status = input.required<Task['status']>();

  /** Slimmer and with a status dot, for a table row. */
  readonly compact = input(false);
}
