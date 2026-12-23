import { Routes } from '@angular/router';
import { TaskDetail } from './tasks/task-detail/task-detail';
import { TaskFeed } from './tasks/task-feed/task-feed';
import { TaskList } from './tasks/task-list/task-list';
import { TaskTable } from './tasks/task-table/task-table';

export const routes: Routes = [
  { path: '', component: TaskList },
  { path: 'feed', component: TaskFeed },
  { path: 'table', component: TaskTable },
  { path: 'tasks/:id', component: TaskDetail },
];
