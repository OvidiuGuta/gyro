import type { Task } from '@gyro/mocks';
import { placeTask } from './place-task';

const TEMPORARY_ID_PREFIX = 'new-';

/**
 * The task to show for a create the server has not answered yet. `sequence` counts this session's
 * creates, so waiting tasks keep their order. The id starts with a letter, so `placeTask` puts it
 * after every server id, where the server will put the real task.
 */
export function temporaryTask(title: string, sequence: number): Task {
  return {
    id: `${TEMPORARY_ID_PREFIX}${sequence}`,
    title,
    status: 'open',
    updatedAt: new Date().toISOString(),
    version: 1,
  };
}

/** True for a task the server has not given an id yet, so it has no page and cannot be deleted. */
export function isTemporary(task: Task): boolean {
  return task.id.startsWith(TEMPORARY_ID_PREFIX);
}

/**
 * Returns the confirmed task list for `status` with `saved`, the server's answer to a create, in
 * place of its temporary task.
 */
export function replaceTemporary(
  list: readonly Task[],
  saved: Task,
  status: Task['status'] | undefined,
): Task[] {
  return swapTemporary(list, saved, (confirmed) => placeTask(confirmed, saved, status));
}

/** Does what `replaceTemporary` does in the feed, which starts with the newest task. */
export function replaceTemporaryInFeed(feed: readonly Task[], saved: Task): Task[] {
  return swapTemporary(feed, saved, (confirmed) => [saved, ...confirmed]);
}

/**
 * Drops every temporary task and adds `saved` with `add`. A confirmed list holds no temporary task
 * but those of answered creates, as a waiting one is only shown on top. A copy of `saved` the list
 * already holds came from a later fetch, so it stays.
 */
function swapTemporary(
  list: readonly Task[],
  saved: Task,
  add: (confirmed: readonly Task[]) => Task[],
): Task[] {
  const confirmed = list.filter((task) => !isTemporary(task));
  return confirmed.some(({ id }) => id === saved.id) ? confirmed : add(confirmed);
}
