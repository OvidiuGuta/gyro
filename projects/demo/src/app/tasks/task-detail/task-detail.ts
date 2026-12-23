import { DatePipe } from '@angular/common';
import { Component, computed, input, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectMutation, injectQuery } from 'ng-gyro';
import { Alert } from '../../alert/alert';
import { OutlineButton } from '../../outline-button/outline-button';
import { StatusBadge } from '../status-badge/status-badge';
import * as tasks from '../tasks.api';

/** The `/tasks/:id` page: shows, edits, and manually refreshes one task. */
@Component({
  selector: 'app-task-detail',
  imports: [Alert, DatePipe, OutlineButton, RouterLink, StatusBadge],
  styleUrl: './task-detail.css',
  templateUrl: './task-detail.html',
})
export class TaskDetail {
  readonly id = input.required<string>();

  protected readonly task = injectQuery(tasks.byId, this.id);
  protected readonly update = injectMutation(tasks.update);
  protected readonly titleDraft = linkedSignal(() => this.task.data()?.title ?? '');

  protected readonly canSaveTitle = computed(() => {
    const current = this.task.data();
    const draft = this.titleDraft().trim();
    return Boolean(current && draft && draft !== current.title);
  });

  protected onTitleInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.titleDraft.set(event.target.value);
    }
  }

  protected saveTitle(event: SubmitEvent): void {
    event.preventDefault();
    const current = this.task.data();
    const title = this.titleDraft().trim();
    if (!current || !title || title === current.title) return;
    this.update.mutate({ id: current.id, title });
  }

  protected toggleStatus(): void {
    const current = this.task.data();
    if (!current) return;
    this.update.mutate({
      id: current.id,
      status: current.status === 'done' ? 'open' : 'done',
    });
  }
}
