import * as testingApi from './public-api';

describe('ng-gyro/testing entry point', () => {
  it('exports the testing harness API and removes the NG_GYRO_TESTING placeholder', () => {
    expect(testingApi.provideGyroTesting).toBeTypeOf('function');
    expect(testingApi.GyroTestingController).toBeTypeOf('function');
    expect('NG_GYRO_TESTING' in testingApi).toBe(false);
  });
});
