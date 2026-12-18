import { TestBed } from '@angular/core/testing';
import { tasks } from '@gyro/mocks';
import { TaskList } from './task-list';

describe('TaskList', () => {
  it('shows a loading state, then the titles of the tasks GET /api/tasks serves', async () => {
    const fixture = TestBed.createComponent(TaskList);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Loading tasks');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      const items = fixture.nativeElement.querySelectorAll('li');
      expect([...items].map((li: HTMLElement) => li.textContent?.trim())).toEqual(
        tasks.map((task) => task.title),
      );
    });
  });

  it('counts the open and done tasks', async () => {
    const fixture = TestBed.createComponent(TaskList);
    const count = (status: string) =>
      fixture.nativeElement.querySelector(`[data-status-count="${status}"]`)?.textContent?.trim();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe(String(tasks.filter((task) => task.status === 'open').length));
      expect(count('done')).toBe(String(tasks.filter((task) => task.status === 'done').length));
    });
  });
});
