import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Task } from '@gyro/mocks';
import { isTemporary } from '../../temporary-task';
import { StatusDot } from '../status-dot/status-dot';

/**
 * One task in the list: a link to its page and a delete button. A task the server has not created
 * yet has neither, as nothing can reach it there.
 */
@Component({
  selector: 'app-task-row',
  imports: [RouterLink, StatusDot],
  styleUrl: './task-row.css',
  templateUrl: './task-row.html',
  host: { class: 'flex hover:bg-zinc-800/60' },
})
export class TaskRow {
  readonly task = input.required<Task>();

  /** The delete button was pressed. */
  readonly remove = output<void>();

  protected readonly temporary = computed(() => isTemporary(this.task()));
}
