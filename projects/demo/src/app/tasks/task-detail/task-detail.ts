import { Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { injectQuery } from 'ng-gyro';
import * as tasks from '../tasks.api';

/** The `/tasks/:id` page: shows one task, its id bound from the route. */
@Component({
  selector: 'app-task-detail',
  imports: [DatePipe, RouterLink],
  styleUrl: './task-detail.css',
  templateUrl: './task-detail.html',
})
export class TaskDetail {
  readonly id = input.required<string>();

  protected readonly task = injectQuery(tasks.byId, this.id);
}
