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

function getButton(root: HTMLElement, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find((candidate) =>
    candidate.textContent?.includes(label),
  );
  if (!button) throw new Error(`Expected button containing "${label}"`);
  return button;
}

function getElement<T extends Element>(root: HTMLElement, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Expected element matching "${selector}"`);
  return found;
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

  it('saves an edited title and refreshes the detail view with the updated task', async () => {
    const fixture = mount('2');
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(tasks[1].title);
    });

    const input = getElement<HTMLInputElement>(element, 'input[name="title"]');
    input.value = 'Set up the updated workspace';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    getElement<HTMLFormElement>(element, 'form').dispatchEvent(new Event('submit'));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe('Set up the updated workspace');
    });
    expect(element.textContent).toContain(String(tasks[1].version + 1));
  });

  it('toggles the task status and refreshes the detail view', async () => {
    const fixture = mount('2');
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(tasks[1].title);
    });

    getButton(element, 'Mark done').click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(
        [...element.querySelectorAll('button')].some((button) =>
          button.textContent?.includes('Mark open'),
        ),
      ).toBe(true);
    });
  });

  it('shows an error when saving an edit fails', async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiClient,
          useValue: {
            get: async () => tasks[1],
            patch: async () => Promise.reject(new Error('500')),
          },
        },
      ],
    });
    const fixture = mount('2');
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(tasks[1].title);
    });

    getButton(element, 'Mark done').click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Could not save changes');
    });
  });

  it('re-fetches GET /api/tasks/:id when Refresh is clicked', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(tasks[1])
      .mockResolvedValueOnce({ ...tasks[1], title: 'Refreshed from server', version: 9 });
    TestBed.configureTestingModule({
      providers: [{ provide: ApiClient, useValue: { get, patch: vi.fn() } }],
    });
    const fixture = mount('2');
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe(tasks[1].title);
    });
    expect(get).toHaveBeenCalledTimes(1);

    getButton(element, 'Refresh').click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe('Refreshed from server');
    });
    expect(get).toHaveBeenCalledTimes(2);
  });
});
