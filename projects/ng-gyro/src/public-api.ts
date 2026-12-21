/*
 * Public API Surface of ng-gyro
 */

export { provideGyro } from './lib/config';
export type { GyroConfig } from './lib/config';
export { injectGyro } from './lib/inject-gyro';
export type { GyroHandle } from './lib/inject-gyro';
export { injectQuery, SKIP } from './lib/inject-query';
export { defineQuery } from './lib/query';
export type { QueryContext, QueryDefinition, QueryRef, QueryStatus } from './lib/query';
export { SchemaValidationError } from './lib/schema-validation';
export { defineTag } from './lib/tag';
export type { Tag } from './lib/tag';
