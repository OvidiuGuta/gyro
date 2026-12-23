import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { tasks as seed } from '@gyro/mocks';
import {
  GyroTestingController,
  provideGyroTesting,
  stub,
  stubError,
  type GyroStub,
} from 'ng-gyro/testing';
import * as tasks from '../tasks.api';
import { TaskDetail } from './task-detail';

function mount(id: string, ...stubs: GyroStub[]) {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(), provideGyroTesting(...stubs)],
  });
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
  it('shows a loading state while pending, then the task with its id, and links back to the list', async () => {
    const fixture = mount('2');
    const gyro = TestBed.inject(GyroTestingController);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).toContain('Loading task');

    gyro.expectOne(tasks.byId, '2').flush(seed[1]);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(seed[1].title);
    });
    expect(element.querySelector('a[href="/"]')).not.toBeNull();
    gyro.verify();
  });

  it('shows an error when loading the task fails', async () => {
    const fixture = mount('missing', stubError(tasks.byId, new Error('Not found')));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Could not load this task');
    });
    expect(fixture.nativeElement.querySelector('h1')).toBeNull();
  });

  it('saves an edited title, triggers tag invalidation, and refetches the updated task', async () => {
    const fixture = mount('2', stub(tasks.byId, seed[1]));
    const gyro = TestBed.inject(GyroTestingController);
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(seed[1].title);
    });

    const input = getElement<HTMLInputElement>(element, 'input[name="title"]');
    input.value = 'Set up the updated workspace';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const updated = {
      ...seed[1],
      title: 'Set up the updated workspace',
      version: seed[1].version + 1,
    };
    gyro.clearStub(tasks.byId);
    getElement<HTMLFormElement>(element, 'form').dispatchEvent(new Event('submit'));

    gyro
      .expectOne(tasks.update, { id: '2', title: 'Set up the updated workspace' })
      .flush(updated);

    await vi.waitFor(() => {
      gyro.expectOne(tasks.byId, '2').flush(updated);
    });

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe('Set up the updated workspace');
    });
    expect(element.textContent).toContain(String(updated.version));
    gyro.verify();
  });

  it('toggles the task status and refetches the updated task', async () => {
    const updated = {
      ...seed[1],
      status: 'done' as const,
      version: seed[1].version + 1,
    };
    const fixture = mount(
      '2',
      stub(tasks.byId, seed[1]),
      stub(tasks.update, () => updated),
    );
    const gyro = TestBed.inject(GyroTestingController);
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(seed[1].title);
    });

    gyro.stub(tasks.byId, updated);
    getButton(element, 'Mark done').click();

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(
        [...element.querySelectorAll('button')].some((button) =>
          button.textContent?.includes('Mark open'),
        ),
      ).toBe(true);
    });
    gyro.verify();
  });

  it('shows an error when saving an edit fails', async () => {
    const fixture = mount('2', stub(tasks.byId, seed[1]));
    const gyro = TestBed.inject(GyroTestingController);
    const element: HTMLElement = fixture.nativeElement;

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent).toContain(seed[1].title);
    });

    getButton(element, 'Mark done').click();
    gyro.expectOne(tasks.update, { id: '2', status: 'done' }).error(new Error('Server error'));

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.textContent).toContain('Could not save changes');
    });
    gyro.verify();
  });

  it('shows an edit at once while the save is pending, and undoes it with an error message when it fails', async () => {
    const fixture = mount('2', stub(tasks.byId, seed[1]));
    const gyro = TestBed.inject(GyroTestingController);
    const element: HTMLElement = fixture.nativeElement;
    const title = () => element.querySelector('h1')?.textContent?.trim();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(title()).toBe(seed[1].title);
    });
    gyro.clearStub(tasks.byId);

    const input = getElement<HTMLInputElement>(element, 'input[name="title"]');
    input.value = 'Edited';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    getElement<HTMLFormElement>(element, 'form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(title()).toBe('Edited');
    gyro.expectNone(tasks.byId);
    const save = gyro.expectOne(tasks.update, { id: '2', title: 'Edited' });

    save.error(new Error('Server error'));
    await vi.waitFor(() => gyro.expectOne(tasks.byId, '2').flush(seed[1]));
    await fixture.whenStable();
    expect(title()).toBe(seed[1].title);
    expect(element.textContent).toContain('Could not save changes');
    gyro.verify();
  });

  it('re-fetches tasks.byId when Refresh is clicked', async () => {
    const fixture = mount('2');
    const gyro = TestBed.inject(GyroTestingController);
    const element: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();

    gyro.expectOne(tasks.byId, '2').flush(seed[1]);

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe(seed[1].title);
    });

    getButton(element, 'Refresh').click();
    gyro
      .expectOne(tasks.byId, '2')
      .flush({ ...seed[1], title: 'Refreshed from server', version: 9 });

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('h1')?.textContent?.trim()).toBe('Refreshed from server');
    });
    gyro.verify();
  });
});
