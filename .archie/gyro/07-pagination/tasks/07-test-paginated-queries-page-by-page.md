# 07 — Test paginated queries page by page

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3, #5
**Integration:** deferred to #8
**Builds:** the `ng-gyro/testing` contract and the interceptor seam that passes the Page along (User Stories 52, 53)

**Demoable outcome:** A component test loads a paginated list one page at a time with `ng-gyro/testing`, choosing what each page answers.

- [x] `expectOne` on a paginated definition returns a call whose `page` is the Page being loaded, for the first page and each later one.
- [x] Flushing a Page Result runs the definition's own `items` and `nextPage`, so the component shows the items and knows whether there are more.
- [x] Failing the first page's call shows as the query's error.
- [x] Failing a later page's call leaves the loaded items in place, and `loadMore()` then makes a new call for the same page.
- [x] `match` and `expectNone` accept a paginated definition and match on args.
- [x] `stub` and `stubError` take a value or a function that receives the args and the `page`, and `clearStub` removes them.
- [x] `testDefinition` on a paginated definition runs one page, the first by default, and gives access to `items`, `nextPage` and `tags`, with no component.
- [x] Args, `page` and the flushed Page Result are typed from the definition, and a wrong one does not compile.
- [x] The demo's feed component is tested with it, and `pnpm size` passes with `ng-gyro/testing` within 10 kB.

## Proof

_Built on:_ 525ff2d6ba3363b235f97f644fcb5c7e01c03fb3

- `expectOne` returns a call whose `page` is the Page being loaded, first and later — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `hands out one call per page with its Page, and runs the definition's own items and nextPage on what is flushed`, `hands out the calls of a refresh one after the other`, passing
- Flushing runs the definition's own `items` and `nextPage` — test: the first of those two, which reads the items and `hasMore` after each page, passing
- Failing the first page's call shows as the query's error — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `shows a failed first page as the query's error`, passing
- Failing a later page keeps the items, and `loadMore()` makes a new call for it — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `keeps the loaded items when a later page fails, and hands out a new call for that page`, passing
- `match` and `expectNone` take a paginated definition and match on args — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `matches on args in match() and expectNone(), and hands out the first cursor of a zero-arg query`, passing
- `stub` and `stubError` take a value or a function of the args and the `page`, and `clearStub` removes them — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` › `answers every page from a stub function that gets the args and the Page, until clearStub()`, `fails a page from a stubError() value or function, and takes a fixed Page Result`, passing
- `testDefinition` runs one page and gives access to `items`, `nextPage` and `tags` — test: `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `runs the first page by default, and any other page or signal it is given`, `gives access to the items, next Page and tags of the definition`, passing
- Args, `page` and the Page Result are typed from the definition — test: `projects/ng-gyro/testing/src/lib/testing-controller.spec.ts` and `projects/ng-gyro/testing/src/lib/test-definition.spec.ts` › `rejects wrong args, Pages and Page Results at compile time`, passing
- The demo's feed is tested with it, and `ng-gyro/testing` is within 10 kB — test: `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › the four tests under `while a page is loading or has failed`, passing · gate: 5.73 kB of 10 kB
