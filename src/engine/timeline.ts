export type TimelineEventType =
  | 'subscribe'
  | 'unsubscribe'
  | 'entry:inactive'
  | 'cache:hit'
  | 'cache:stale'
  | 'cache:write'
  | 'dedup:join'
  | 'fetch:start'
  | 'fetch:success'
  | 'fetch:error'
  | 'mutation:start'
  | 'mutation:success'
  | 'mutation:error'
  | 'optimistic:apply'
  | 'optimistic:rollback'
  | 'optimistic:reconcile'
  | 'invalidate'
  | 'invalidate:coalesce'
  | 'poll:tick'
  | 'poll:coalesce'
  | 'sse:connect'
  | 'sse:disconnect'
  | 'sse:invalidate'
  | 'ws:connect'
  | 'ws:disconnect'
  | 'ws:message'
  | 'paginate:load-page'
  | 'paginate:revalidate'
  | 'paginate:page-inactive';

export interface TimelineEvent {
  readonly seq: number;
  readonly timestamp: number;
  readonly type: TimelineEventType;
  readonly queryKey: string;
  readonly cacheKey: string;
  readonly detail?: string;
}

export type TimelineListener = (event: TimelineEvent) => void;

export interface TimelineRecorder {
  record(
    type: TimelineEventType,
    queryKey: string,
    cacheKey: string,
    detail?: string,
  ): TimelineEvent;
  getEvents(): readonly TimelineEvent[];
  clear(): void;
  subscribe(listener: TimelineListener): () => void;
}

export function createTimelineRecorder(): TimelineRecorder {
  let seq = 0;
  const events: TimelineEvent[] = [];
  const listeners = new Set<TimelineListener>();

  return {
    record(type, queryKey, cacheKey, detail) {
      const event: TimelineEvent = {
        seq: ++seq,
        timestamp: Date.now(),
        type,
        queryKey,
        cacheKey,
        ...(detail !== undefined ? { detail } : {}),
      };
      events.push(event);
      for (const listener of Array.from(listeners)) {
        listener(event);
      }
      return event;
    },

    getEvents() {
      return [...events];
    },

    clear() {
      events.length = 0;
      seq = 0;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function formatTimeline(events: readonly TimelineEvent[]): string {
  return events
    .map((event) => {
      const suffix = event.detail ? ` (${event.detail})` : '';
      return `#${event.seq} [${event.type}] ${event.cacheKey}${suffix}`;
    })
    .join('\n');
}
