/*
 * Public API Surface of ng-gyro/testing
 */

export type { MatchPredicate, TestCall } from './lib/test-call';
export {
  testDefinition,
  type ActionTestHandle,
  type DefinitionRunOptions,
  type MutationTestHandle,
  type QueryTestHandle,
} from './lib/test-definition';
export {
  GyroTestingController,
  provideGyroTesting,
  stub,
  stubError,
  type GyroStub,
} from './lib/testing-controller';
