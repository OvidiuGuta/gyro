# 05 — A failed page keeps the list

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #4
**Integration:** deferred to #8
**Builds:** `loadMoreError`, the "An error thrown by `items`, `nextPage` or `itemId`" behaviour, the feed's error message and Retry button, and the package README recipes (User Stories 25 to 28, 57, 60)

**Demoable outcome:** After "Fail next page", scrolling `/feed` keeps every loaded task, shows "Could not load more", and Retry carries on from there.

- [x] After "Fail next page", reaching the bottom keeps the loaded tasks and shows "Could not load more" with a Retry button below them.
- [x] The scroll trigger sends nothing more until Retry is pressed. Retry clears the message and loads the page that failed.
- [x] A failed next page leaves `status`, `error`, `hasMore` and the items as they were.
- [x] `loadMoreError` clears on the next `loadMore()` and on a successful refresh.
- [x] A failed first load shows in `error` and `status`, not in `loadMoreError`.
- [x] An error thrown by `items`, `nextPage` or `itemId` is reported as the failure of the load that ran it, and the list stays as it was.
- [x] The package README shows the skip/take recipe with the short-page rule, the cursor variant and an `IntersectionObserver` trigger that waits after a failure. Each compiles as written.
- [x] `pnpm size` passes.

## Proof

_Built on:_ 14a4b0d9ee2afa99c6546ca5849d993f82de3ce5

- After "Fail next page", the loaded tasks stay with "Could not load more" and Retry below them — test: `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `keeps the tasks when the next page fails, and asks for it again only once Retry is pressed`, passing · app: reached the bottom → 20 rows kept, the message and Retry under them
- The trigger waits for Retry, which clears the message and loads the page that failed — test: the same, passing · app: scrolling away and back 4 times sent nothing; Retry asked for skip 20 again → 40 rows, message gone, and scrolling carried on to 60
- A failed next page leaves `status`, `error`, `hasMore` and the items as they were — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `shows a failed next page in loadMoreError alone, clears it on loadMore(), and carries on from that page`, passing
- `loadMoreError` clears on the next `loadMore()` and on a successful refresh — test: the same, and `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `keeps loadMoreError through a failed refresh, and clears it on a successful one`, passing
- A failed first load shows in `error` and `status`, not in `loadMoreError` — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `shows a failed first load and a failed refresh in error and status, not in loadMoreError`, passing
- An error thrown by `items`, `nextPage` or `itemId` is that load's failure, and the list stays — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `takes an error thrown by items as the failure of the load that ran it, and leaves the list as it was`, and for `nextPage` and `itemId`, passing
- The README shows the three recipes, each compiling as written — diff: `projects/ng-gyro/README.md:5`, "Paginated lists" with skip/take, cursor and scroll · not driven: documentation; the engineer extracted the blocks, compiled them with `ngc` and strict templates, and ran the scroll and cursor recipes in a throwaway spec
- `pnpm size` passes — gate: `ng-gyro` 6.22 kB of 6.25 kB
