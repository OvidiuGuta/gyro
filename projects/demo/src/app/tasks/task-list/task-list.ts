import { Component, ErrorHandler, inject, input, signal } from '@angular/core';
import type { Task } from '@gyro/mocks';
import { injectGyro, injectMutation, injectQuery } from 'ng-gyro';
import { Alert } from '../../alert/alert';
import * as tasks from '../tasks.api';
import { replaceTemporary, replaceTemporaryInFeed } from '../temporary-task';
import { NewTaskForm } from './new-task-form/new-task-form';
import { StatusTabs } from './status-tabs/status-tabs';
import { TaskRow } from './task-row/task-row';

/** Reads `?status=` from the URL. Anything but a known status shows every task. */
function parseStatus(value: unknown): Task['status'] | undefined {
  return value === 'open' || value === 'done' ? value : undefined;
}

/** The `/` page: lists the tasks of the chosen status tab, and creates and deletes tasks. */
@Component({
  selector: 'app-task-list',
  imports: [Alert, NewTaskForm, StatusTabs, TaskRow],
  styleUrl: './task-list.css',
  templateUrl: './task-list.html',
})
export class TaskList {
  /** The chosen tab, bound from the `status` query parameter. */
  readonly status = input(undefined, { transform: parseStatus });

  protected readonly tasks = injectQuery(tasks.list, this.status);
  private readonly cache = injectGyro();
  private readonly errorHandler = inject(ErrorHandler);
  private readonly createTask = injectMutation(tasks.create);
  private readonly removeTask = injectMutation(tasks.remove);

  /** The new-task field's text. */
  protected readonly newTitle = signal('');

  /**
   * Says which save failed, until the next one starts. Kept here because saves overlap, and a
   * mutation ref only holds the error of its latest call.
   */
  protected readonly saveError = signal<string | undefined>(undefined);

  /** Creates a task. If that fails, its title goes back to the field unless a new one is being typed. */
  protected async add(title: string): Promise<void> {
    this.saveError.set(undefined);
    let saved: Task;
    try {
      saved = await this.createTask.mutateAsync({ title });
    } catch (error) {
      this.reportFailedSave(`Could not add "${title}".`, error);
      this.newTitle.update((current) => current || title);
      return;
    }
    try {
      // Before the refetch lands, so no list ever shows the temporary task beside the saved one. An
      // update also runs on the result of a fetch in flight, which may bring the saved one already.
      this.cache.update(tasks.list, (list, status) => replaceTemporary(list, saved, status));
      this.cache.update(tasks.feed, (feed) => replaceTemporaryInFeed(feed, saved));
    } catch (error) {
      // The task was saved, so this is a bug to report, not a failed save to show.
      this.errorHandler.handleError(error);
    }
  }

  protected async remove({ id, title }: Task): Promise<void> {
    this.saveError.set(undefined);
    try {
      await this.removeTask.mutateAsync(id);
    } catch (error) {
      this.reportFailedSave(`Could not delete "${title}".`, error);
    }
  }

  /** Shows `message` on the page, and logs it with its cause. */
  private reportFailedSave(message: string, error: unknown): void {
    this.saveError.set(message);
    console.error(message, error);
  }
}
