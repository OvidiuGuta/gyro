import { Routes } from '@angular/router';
import { TaskDetail } from './tasks/task-detail/task-detail';
import { TaskList } from './tasks/task-list/task-list';

export const routes: Routes = [
  { path: '', component: TaskList },
  { path: 'tasks/:id', component: TaskDetail },
];
