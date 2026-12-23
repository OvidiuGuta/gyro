import { Component, input } from '@angular/core';
import type { Task } from '@gyro/mocks';

/** A dot in the color of a task status. Decorative, unless its user gives it a role and a label. */
@Component({
  selector: 'app-status-dot',
  styleUrl: './status-dot.css',
  templateUrl: './status-dot.html',
  host: { class: 'shrink-0' },
})
export class StatusDot {
  readonly status = input.required<Task['status']>();
}
