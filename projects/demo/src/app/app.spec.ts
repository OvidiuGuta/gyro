import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NG_GYRO_TESTING } from 'ng-gyro/testing';
import { routes } from './app.routes';
import { TaskDetail } from './tasks/task-detail/task-detail';
import { TaskList } from './tasks/task-list/task-list';

describe('App routes', () => {
  it('shows the task list at /', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/', TaskList);
  });

  it('shows the task at /tasks/:id, with the id bound from the route', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes, withComponentInputBinding())],
    });
    const harness = await RouterTestingHarness.create();

    const detail = await harness.navigateByUrl('/tasks/2', TaskDetail);

    expect(detail.id()).toBe('2');
  });

  it('resolves the ng-gyro/testing secondary entry point by package name', () => {
    expect(NG_GYRO_TESTING).toBe('ng-gyro/testing');
  });
});
