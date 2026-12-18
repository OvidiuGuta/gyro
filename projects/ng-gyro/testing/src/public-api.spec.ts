import { NG_GYRO_TESTING } from './public-api';

describe('ng-gyro/testing entry point', () => {
  it('exposes its placeholder export', () => {
    expect(NG_GYRO_TESTING).toBe('ng-gyro/testing');
  });
});
