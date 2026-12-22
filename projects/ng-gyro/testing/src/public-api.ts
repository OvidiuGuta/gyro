/*
 * Public API Surface of ng-gyro/testing
 */

export type { MatchPredicate, TestCall } from './lib/test-call';
export {
  GyroTestingController,
  provideGyroTesting,
  stub,
  stubError,
  type GyroStub,
} from './lib/testing-controller';
