import { bootstrapApplication } from '@angular/platform-browser';
import { handlers } from '@gyro/mocks';
import { setupWorker } from 'msw/browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// The demo always runs on the fake API: the MSW worker starts before the app, in every build configuration.
setupWorker(...handlers)
  .start()
  .then(() => bootstrapApplication(App, appConfig))
  .catch((err) => console.error(err));
