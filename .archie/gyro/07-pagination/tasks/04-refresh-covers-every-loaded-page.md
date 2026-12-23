# 04 — A refresh covers every loaded page

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #8
**Builds:** the "One request at a time per list", "A refresh", "Overlaps" and "Nobody watching" behaviours, and a poll that comes due while a page loads (User Stories 29 to 36)

**Demoable outcome:** With several pages loaded on `/feed`, a change on the server updates the whole list in one step, with no gaps, no repeats and no jump back to the first page.

- [x] With 3 pages loaded, an "SSE update" sends 3 requests in order and the list then changes once, still showing 3 pages.
- [x] After an insert or a delete on the server, a refresh leaves no task repeated and none missing.
- [x] The old list stays complete until the refresh is done, and stays as it was if any page of the refresh fails, with the error in `error` and `status`.
- [x] A refresh of a list that became shorter stops at its new end and sends no further requests.
- [x] Reaching the bottom during a refresh shows the loading sign at once, and the next page loads when the refresh is done, whether it succeeded or failed.
- [x] An invalidation during a next page lets that page land, then refreshes every page, the new one included.
- [x] With a next page and a Trailing Refetch both waiting, the next page loads first and the refresh then covers it.
- [x] A poll refreshes every loaded page. One that comes due while a next page loads runs right after it, and loading more does not restart the countdown.
- [x] A list nobody shows is marked stale with no request. Returning to it shows it at once and refreshes every page behind it.
- [x] When the last component leaves, a running request finishes and a waiting next page is dropped.
- [x] A list evicted or reset during a refresh sends no further page requests.

## Proof

_Built on:_ 41302d9029f4e95431301e08bdc6e9203542c55a

- With 3 pages loaded, 3 requests in order, then one change, still 3 pages — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `requests every loaded page in order, one at a time, and changes the whole list once at the end`, passing · app: "SSE update" on `/feed` with 60 rows → skip 0, 20, 40, still 60 rows
- No task repeated or missing after an insert or a delete — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `repeats and misses no item after an insert or a delete on the server`; `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `refreshes all 3 loaded pages in order after tasks are added or deleted, repeating and missing none`, passing · app: 100 tasks inserted → 80 rows, all different
- The old list stays until the refresh is done, and stays if a page fails, with the error in `error` and `status` — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `keeps the whole old list and shows the error when page 1 fails, then recovers all of it`, and for pages 2 and 3, passing · app: a slow refresh went from the full old list to the full new one with nothing between; a failed one kept all 80 rows and showed "Could not load tasks."
- A list that became shorter stops at its new end — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `stops at the new end of a list that became shorter, and asks for no more pages than that after`, passing
- Reaching the bottom during a refresh shows the loading sign at once, and the page loads after it either way — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `makes a loadMore() during a refresh wait, and loads the page once the refresh succeeds` and `fails`; `projects/demo/src/app/tasks/task-feed/task-feed.spec.ts` › `shows the loading sign at once at the bottom during a refresh, and loads the next page after it`, passing · app: with "Slow pages" on, the sign showed during the refresh and skip 60 followed skip 40
- An invalidation during a next page lets it land, then refreshes every page — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `lands a next page that was invalidated while it loaded, then refreshes every page once, the new one included`, passing
- With both waiting, the next page goes first and the refresh covers it — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `loads the next page before the Trailing Refetch, which then covers it, with loadMore() first` and `the invalidation first`, passing
- Polls refresh every page, run right after a next page, and are not restarted by loading more — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `refreshes every loaded page, then counts a full interval from the last one`, `runs a poll that comes due while a next page loads right after it, covering that page`, `counts from the refresh, not from the next page that waited for it`, passing
- A list nobody shows goes stale with no request and refreshes on return — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `marks a list nobody shows stale with no request, then shows it at once on return and refreshes every page`, passing
- When the last component leaves, a running request finishes and a waiting page is dropped — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `finishes a refresh the last component left, and drops the next page waiting for it`, passing
- A list evicted or reset during a refresh asks for no further page — test: `projects/ng-gyro/src/lib/inject-paginated-query.spec.ts` › `sends no further page request once the list is evicted mid-refresh`, `sends no further page request once reset() ran mid-refresh`, passing
