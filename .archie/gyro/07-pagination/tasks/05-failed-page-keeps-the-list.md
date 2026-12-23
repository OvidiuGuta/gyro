# 05 — A failed page keeps the list

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #4
**Integration:** deferred to #8
**Builds:** `loadMoreError`, the "An error thrown by `items`, `nextPage` or `itemId`" behaviour, the feed's error message and Retry button, and the package README recipes (User Stories 25 to 28, 57, 60)

**Demoable outcome:** After "Fail next page", scrolling `/feed` keeps every loaded task, shows "Could not load more", and Retry carries on from there.

- [ ] After "Fail next page", reaching the bottom keeps the loaded tasks and shows "Could not load more" with a Retry button below them.
- [ ] The scroll trigger sends nothing more until Retry is pressed. Retry clears the message and loads the page that failed.
- [ ] A failed next page leaves `status`, `error`, `hasMore` and the items as they were.
- [ ] `loadMoreError` clears on the next `loadMore()` and on a successful refresh.
- [ ] A failed first load shows in `error` and `status`, not in `loadMoreError`.
- [ ] An error thrown by `items`, `nextPage` or `itemId` is reported as the failure of the load that ran it, and the list stays as it was.
- [ ] The package README shows the skip/take recipe with the short-page rule, the cursor variant and an `IntersectionObserver` trigger that waits after a failure. Each compiles as written.
- [ ] `pnpm size` passes.
