# NgGyro

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.3.0.

## Paginated lists

`definePaginatedQuery` loads one growing list a page at a time. You say where the items sit in a response and what the next page is.

### Skip and take

A page shorter than `take` is the last one, so the API needs no total:

```ts
// task-feed.query.ts
import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { definePaginatedQuery } from 'ng-gyro';

export interface Task {
  readonly id: string;
  readonly title: string;
}

export const taskFeed = definePaginatedQuery(() => {
  const http = inject(HttpClient);
  return {
    firstPage: { skip: 0, take: 20 },
    handler: (_args, { page }) => http.get<{ items: Task[] }>('/api/tasks', { params: page }),
    items: (result) => result.items,
    nextPage: (result, { skip, take }) =>
      result.items.length < take ? undefined : { skip: skip + take, take },
    // Optional: drops a task that a newer one pushed down into the next page.
    itemId: (task) => task.id,
  };
});
```

Keep `handler`, `items` and `nextPage` in this order, as TypeScript infers their types from top to bottom.

### Cursor

The first request has no cursor, and the list ends when the API sends none back:

```ts
// message-feed.query.ts
import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { definePaginatedQuery } from 'ng-gyro';

export interface MessagePage {
  readonly messages: { readonly id: string; readonly text: string }[];
  readonly nextCursor: string | null;
}

export const messageFeed = definePaginatedQuery(() => {
  const http = inject(HttpClient);
  return {
    // The cast says what a later cursor is, as the first one is missing.
    firstPage: undefined as string | undefined,
    handler: (_args, { page: cursor }) =>
      http.get<MessagePage>('/api/messages', { params: cursor ? { cursor } : {} }),
    items: (result) => result.messages,
    nextPage: (result) => result.nextCursor,
  };
});
```

### Load more on scroll

`loadMore()` does nothing while a page is loading or after the last one, so a scroll trigger can call it freely. If a page fails, the loaded items stay and `loadMoreError` is set. Here the message and its Retry button take the trigger's place, so scrolling does not ask for that page again:

```ts
// task-feed.ts
import { Component, effect, ElementRef, viewChild } from '@angular/core';
import { injectPaginatedQuery } from 'ng-gyro';
import { taskFeed } from './task-feed.query';

@Component({
  selector: 'app-task-feed',
  template: `
    @for (task of tasks.data(); track task.id) {
      <p>{{ task.title }}</p>
    }
    @if (tasks.loadMoreError()) {
      <p>Could not load more. <button type="button" (click)="tasks.loadMore()">Retry</button></p>
    } @else if (tasks.hasMore()) {
      <div #trigger>Loading more…</div>
    }
  `,
})
export class TaskFeed {
  protected readonly tasks = injectPaginatedQuery(taskFeed);
  private readonly trigger = viewChild<ElementRef<Element>>('trigger');

  constructor() {
    effect((onCleanup) => {
      // An observer only reports changes. A new one per page also reports a trigger still in view.
      this.tasks.lastResult();
      const trigger = this.trigger()?.nativeElement;
      if (!trigger) return;
      const observer = new IntersectionObserver((entries) => {
        if (entries.at(-1)?.isIntersecting) this.tasks.loadMore();
      });
      observer.observe(trigger);
      onCleanup(() => observer.disconnect());
    });
  }
}
```

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the library, run:

```bash
ng build ng-gyro
```

This command will compile your project, and the build artifacts will be placed in the `dist/` directory.

### Publishing the Library

Once the project is built, you can publish your library by following these steps:

1. Navigate to the `dist` directory:

   ```bash
   cd dist/ng-gyro
   ```

2. Run the `npm publish` command to publish your library to the npm registry:
   ```bash
   npm publish
   ```

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
