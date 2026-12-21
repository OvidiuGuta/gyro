// Vitest setup file only (it uses the test globals): runs before every library and demo test file,
// serves `@gyro/mocks` through `msw/node`, fails any request no handler matches, and resets the
// task store after every test.
import { handlers, resetTaskStore } from '@gyro/mocks';
import { setupServer } from 'msw/node';

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  resetTaskStore();
});
afterAll(() => server.close());
