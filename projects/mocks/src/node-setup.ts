// Vitest setup file only (it uses the test globals): runs before every library and demo test file,
// serves `@gyro/mocks` through `msw/node` and fails any request no handler matches.
import { handlers } from '@gyro/mocks';
import { setupServer } from 'msw/node';

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
