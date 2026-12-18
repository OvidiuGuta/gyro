import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NG_GYRO_TESTING } from 'ng-gyro/testing';
import { routes } from './app.routes';
import { TaskList } from './tasks/task-list/task-list';

describe('App routes', () => {
  it('shows the task list at /', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/', TaskList);
  });

  it('resolves the ng-gyro/testing secondary entry point by package name', () => {
    expect(NG_GYRO_TESTING).toBe('ng-gyro/testing');
  });
});
