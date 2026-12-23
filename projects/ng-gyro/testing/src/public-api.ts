/*
 * Public API Surface of ng-gyro/testing
 */

export type { MatchPredicate, PaginatedTestCall, TestCall } from './lib/test-call';
export type { TestChannel } from './lib/test-channel';
export {
  testDefinition,
  type ActionTestHandle,
  type DefinitionRunOptions,
  type MutationTestHandle,
  type PageRunOptions,
  type PaginatedQueryTestHandle,
  type QueryTestHandle,
} from './lib/test-definition';
export {
  GyroTestingController,
  provideGyroTesting,
  stub,
  stubError,
  type GyroStub,
} from './lib/testing-controller';
