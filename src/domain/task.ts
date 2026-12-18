export type TaskStatus = 'open' | 'done';

export interface Task {
  readonly id: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly updatedAt: string;
  readonly version: number;
}

export interface TaskListQuery {
  readonly status?: TaskStatus;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface TaskListResponse {
  readonly items: readonly Task[];
  readonly nextCursor: string | null;
  readonly total: number;
}

export interface TaskSummary {
  readonly total: number;
  readonly open: number;
  readonly done: number;
}

export interface CreateTaskInput {
  readonly title: string;
  readonly status?: TaskStatus;
}

export interface UpdateTaskInput {
  readonly id: string;
  readonly title?: string;
  readonly status?: TaskStatus;
}
