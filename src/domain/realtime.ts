import type { Task } from './task';

export interface SseInvalidateMessage {
  readonly type: 'invalidate';
  readonly tags: readonly string[];
}

export type WsTaskMessage =
  | { readonly type: 'taskUpdated'; readonly task: Task }
  | { readonly type: 'taskCreated'; readonly task: Task }
  | { readonly type: 'taskDeleted'; readonly id: string };
