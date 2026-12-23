import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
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

  it.each([
    { url: '/', args: undefined, tab: 'All' },
    { url: '/?status=open', args: 'open', tab: 'Open' },
    { url: '/?status=done', args: 'done', tab: 'Done' },
    { url: '/?status=archived', args: undefined, tab: 'All' },
  ] as const)('shows the tasks and the current tab for $url', async ({ url, args, tab }) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', component: TaskList }], withComponentInputBinding()),
        provideHttpClient(),
        provideGyroTesting(),
      ],
    });
    const gyro = TestBed.inject(GyroTestingController);
    const harness = await RouterTestingHarness.create(url);

    gyro.expectOne(tasks.list, (status) => status === args).flush([seed[2]]);

    await vi.waitFor(async () => {
      await harness.fixture.whenStable();
      expect(harness.routeNativeElement?.querySelector('li')?.textContent).toContain(seed[2].title);
    });
    const current = harness.routeNativeElement?.querySelector('nav [aria-current="page"]');
    expect(current?.textContent?.trim()).toBe(tab);
    gyro.verify();
  });

  it('says so when no task has the chosen status', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideGyroTesting(stub(tasks.list, []))],
    });
    const fixture = TestBed.createComponent(TaskList);
    fixture.componentRef.setInput('status', 'done');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('ul')?.textContent).toContain('No tasks here');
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
