import { TestBed } from '@angular/core/testing';
import { tasks } from '@gyro/mocks';
import { NG_GYRO } from 'ng-gyro';
import { NG_GYRO_TESTING } from 'ng-gyro/testing';
import { App } from './app';

describe('App', () => {
  it('lists the titles of the tasks served by GET /api/tasks', async () => {
    const fixture = TestBed.createComponent(App);
    await vi.waitFor(async () => {
      await fixture.whenStable();
      const items = fixture.nativeElement.querySelectorAll('li');
      expect([...items].map((li: HTMLElement) => li.textContent?.trim())).toEqual(
        tasks.map((task) => task.title),
      );
    });
  });

  it('counts the open and done tasks', async () => {
    const fixture = TestBed.createComponent(App);
    const count = (status: string) =>
      fixture.nativeElement.querySelector(`[data-status-count="${status}"]`)?.textContent?.trim();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(count('open')).toBe(String(tasks.filter((task) => task.status === 'open').length));
      expect(count('done')).toBe(String(tasks.filter((task) => task.status === 'done').length));
    });
  });

  it('shows the ng-gyro placeholder export', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain(NG_GYRO);
  });

  it('resolves the ng-gyro/testing secondary entry point by package name', () => {
    expect(NG_GYRO_TESTING).toBe('ng-gyro/testing');
  });
});
