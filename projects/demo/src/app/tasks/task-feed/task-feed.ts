import { Component } from '@angular/core';
import { injectMutation, injectPaginatedQuery } from 'ng-gyro';
import { Alert } from '../../alert/alert';
import { OutlineButton } from '../../outline-button/outline-button';
import { TaskRow } from '../task-list/task-row/task-row';
import * as tasks from '../tasks.api';
import { InView } from './in-view';

/** The `/feed` page: every task, newest first, loading more as the user reaches the bottom. */
@Component({
  selector: 'app-task-feed',
  imports: [Alert, InView, OutlineButton, TaskRow],
  styleUrl: './task-feed.css',
  templateUrl: './task-feed.html',
})
export class TaskFeed {
  protected readonly tasks = injectPaginatedQuery(tasks.feed);
  protected readonly removeTask = injectMutation(tasks.remove);
}
