import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectQuery } from 'ng-gyro';
import * as tasks from '../tasks.api';

/** The `/` page: lists every task, each linking to its detail page. */
@Component({
  selector: 'app-task-list',
  imports: [RouterLink],
  styleUrl: './task-list.css',
  templateUrl: './task-list.html',
})
export class TaskList {
  protected readonly tasks = injectQuery(tasks.list);
}
