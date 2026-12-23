/*
 * Public API Surface of ng-gyro
 */

export { defineAction } from './lib/action';
export type { ActionContext, ActionDefinition, ActionRef, ActionStatus } from './lib/action';
export { defineChannel } from './lib/channel';
export type { ChannelControls, ChannelDefinition, ChannelEventContext } from './lib/channel';
export { provideGyro } from './lib/config';
export type { GyroConfig } from './lib/config';
export { injectAction } from './lib/inject-action';
export { injectGyro } from './lib/inject-gyro';
export type { GyroHandle } from './lib/inject-gyro';
export { injectMutation } from './lib/inject-mutation';
export { injectPaginatedQuery } from './lib/inject-paginated-query';
export { injectQuery, SKIP } from './lib/inject-query';
export { defineMutation } from './lib/mutation';
export type {
  MutationContext,
  MutationDefinition,
  MutationRef,
  MutationStatus,
  OptimisticContext,
} from './lib/mutation';
export { definePaginatedQuery } from './lib/paginated-query';
export type { PaginatedQueryDefinition, PaginatedQueryRef } from './lib/paginated-query';
export { defineQuery } from './lib/query';
export type {
  QueryContext,
  QueryDefinition,
  QueryOptions,
  QueryRef,
  QueryStatus,
} from './lib/query';
export { SchemaValidationError } from './lib/schema-validation';
export { defineTag, invalidationOnly } from './lib/tag';
export type { Tag, TypedTag } from './lib/tag';
export { ɵGYRO_CHANNEL_INTERCEPTOR, ɵGYRO_HANDLER_INTERCEPTOR } from './lib/interceptor';
export type { ɵGyroChannelInterceptor, ɵGyroHandlerInterceptor } from './lib/interceptor';
export { ɵcanonicalArgsKey } from './lib/query-engine';
