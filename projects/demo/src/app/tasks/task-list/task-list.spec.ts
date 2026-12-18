import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { tasks } from '@gyro/mocks';
import { ApiClient } from '../../api-client';
import { TaskList } from './task-list';

describe('TaskList', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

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

  it('links each task to its page', async () => {
    const fixture = TestBed.createComponent(TaskList);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      const links = fixture.nativeElement.querySelectorAll('li a');
      expect([...links].map((a: HTMLAnchorElement) => a.getAttribute('href'))).toEqual(
        tasks.map((task) => `/tasks/${task.id}`),
      );
    });
  });

  it('shows an error instead of the tasks when GET /api/tasks fails', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { get: async () => Promise.reject(new Error('500')) } },
      ],
    });
    const fixture = TestBed.createComponent(TaskList);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load tasks');
    });
    expect(fixture.nativeElement.querySelector('ul')).toBeNull();
  });
});
