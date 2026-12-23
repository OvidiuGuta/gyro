import { Component, computed, model, output } from '@angular/core';

/** A one-line form that adds a task and clears at once, ready for the next one. */
@Component({
  selector: 'app-new-task-form',
  styleUrl: './new-task-form.css',
  templateUrl: './new-task-form.html',
})
export class NewTaskForm {
  /** The title as typed so far. Two-way, so a title that could not be saved can be given back. */
  readonly title = model('');

  /** The trimmed title of the task to add, never empty. */
  readonly add = output<string>();

  protected readonly trimmedTitle = computed(() => this.title().trim());

  protected onTitleInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.title.set(event.target.value);
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault();
    const title = this.trimmedTitle();
    if (!title) return;
    this.title.set('');
    this.add.emit(title);
  }
}
