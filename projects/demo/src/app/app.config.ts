import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideGyro } from 'ng-gyro';
import { routes } from './app.routes';
import { tasksSseChannel, tasksWsChannel } from './tasks/tasks.channels';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withFetch()),
    provideRouter(routes, withComponentInputBinding()),
    provideGyro({ channels: [tasksSseChannel, tasksWsChannel] }),
  ],
};
