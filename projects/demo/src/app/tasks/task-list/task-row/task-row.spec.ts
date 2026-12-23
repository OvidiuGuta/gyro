import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { tasks as seed, type Task } from '@gyro/mocks';
import { temporaryTask } from '../../temporary-task';
import { TaskRow } from './task-row';

function mount(task: Task) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(TaskRow);
  fixture.componentRef.setInput('task', task);
  fixture.detectChanges();
  let removals = 0;
  fixture.componentInstance.remove.subscribe(() => removals++);
  const element: HTMLElement = fixture.nativeElement;
  return { element, removals: () => removals };
}

describe('TaskRow', () => {
  it('links the task to its page, with the delete button named after it outside the link', () => {
    const { element, removals } = mount(seed[1]);

    const link = element.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/tasks/2');
    expect(link?.textContent?.trim()).toBe(seed[1].title);
    expect(link?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(seed[1].status);
    expect(link?.querySelector('button')).toBeNull();

    const button = element.querySelector('button');
    expect(button?.getAttribute('aria-label')).toBe(`Delete ${seed[1].title}`);
    button?.click();
    expect(removals()).toBe(1);
  });

  it('shows a temporary task with no link and no delete button', () => {
    const { element } = mount(temporaryTask('Created', 1));

    expect(element.textContent?.trim()).toBe('Created');
    expect(element.querySelector('[href], [tabindex], button')).toBeNull();
  });
});
