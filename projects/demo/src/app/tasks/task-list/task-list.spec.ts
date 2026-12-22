import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { tasks as seed } from '@gyro/mocks';
import { GyroTestingController, provideGyroTesting, stub } from 'ng-gyro/testing';
import * as tasks from '../tasks.api';
import { TaskList } from './task-list';

describe('TaskList', () => {
  it('shows a loading state while pending, then the rendered task titles when flushed', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(TaskList);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Loading tasks');

    gyro.expectOne(tasks.list).flush([...seed]);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      const items = fixture.nativeElement.querySelectorAll('li');
      expect([...items].map((li: HTMLElement) => li.textContent?.trim())).toEqual(
        seed.map((task) => task.title),
      );
    });
    gyro.verify();
  });

  it('links each task to its page', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideGyroTesting(stub(tasks.list, [...seed])),
      ],
    });
    const fixture = TestBed.createComponent(TaskList);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      const links = fixture.nativeElement.querySelectorAll('li a');
      expect([...links].map((a: HTMLAnchorElement) => a.getAttribute('href'))).toEqual(
        seed.map((task) => `/tasks/${task.id}`),
      );
    });
  });

  it('shows an error instead of the tasks when loading fails', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting()],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const fixture = TestBed.createComponent(TaskList);
    fixture.detectChanges();

    gyro.expectOne(tasks.list).error(new Error('Server error'));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load tasks');
    });
    expect(fixture.nativeElement.querySelector('ul')).toBeNull();
    gyro.verify();
  });
});
