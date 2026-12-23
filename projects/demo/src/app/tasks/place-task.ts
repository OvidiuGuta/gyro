import type { Task } from '@gyro/mocks';

/**
 * Returns the cached task list for `status` (every task when `undefined`) as the server will send it
 * once it holds `task`: without the task when its status does not match, otherwise with it in place
 * of any older copy. The server sends tasks in id order, and digits sort by value, so "10" follows "9".
 */
export function placeTask(
  list: readonly Task[],
  task: Task,
  status: Task['status'] | undefined,
): Task[] {
  const others = list.filter(({ id }) => id !== task.id);
  if (status !== undefined && task.status !== status) return others;
  return [...others, task].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}
