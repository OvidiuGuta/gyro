import { provideHttpClient, withFetch } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { tasks } from '@gyro/mocks';
import { TaskList } from './task-list';

describe('TaskList', () => {
  it('shows a loading state, then the titles of the tasks GET /api/tasks serves', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withFetch())],
    });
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

  it('links each task to its page', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withFetch())],
    });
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
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TaskList);
    fixture.detectChanges();

    httpTesting
      .expectOne('/api/tasks')
      .flush('Server error', { status: 500, statusText: 'Internal Server Error' });

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load tasks');
    });
    expect(fixture.nativeElement.querySelector('ul')).toBeNull();
    httpTesting.verify();
  });
});
