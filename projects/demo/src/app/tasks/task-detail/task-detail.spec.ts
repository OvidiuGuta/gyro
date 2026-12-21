import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { tasks } from '@gyro/mocks';
import { ApiClient } from '../../api-client';
import { TaskDetail } from './task-detail';

function mount(id: string) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(TaskDetail);
  fixture.componentRef.setInput('id', id);
  return fixture;
}

describe('TaskDetail', () => {
  it('shows a loading state, then the task with its id, and links back to the list', async () => {
    const fixture = mount('2');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).toContain('Loading task');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(tasks[1].title);
    });
    expect(element.querySelector('a[href="/"]')).not.toBeNull();
  });

  it('shows an error for an unknown id', async () => {
    const fixture = mount('missing');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load this task');
    });
  });

  it('shows an error when the task the API serves breaks its schema', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { get: async () => ({ ...tasks[1], version: '1' }) } },
      ],
    });
    const fixture = mount('2');

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load this task');
    });
    expect(fixture.nativeElement.querySelector('h1')).toBeNull();
  });
});
